import { config } from '../config/index.js';
import { AppError } from '../utils/errors.js';
import { businessDate, dateOnly, positiveId, text, invalid } from '../utils/authValidation.js';
import { fields, patch, integer, previousDay, rule } from '../utils/masterValidation.js';
import { notFound } from './accessPolicy.js';
import { CustomerRepository } from '../repositories/customerRepository.js';
import { refreshDraftRoster } from './draftRosterService.js';

function normalizePhone(phone) {
  if (phone === undefined || phone === null || phone === '') return null;
  const value = text(phone, 'Phone', 1, 20);
  if (!/^\+?[0-9 ]+$/.test(value) || !/[0-9]/.test(value)) throw invalid('Invalid phone number.');
  return value;
}

function requireConfirmation(value) {
  if (value !== true) throw invalid('Explicit confirmation is required.');
}

function dateConflict(code, message) {
  return new AppError(code, 409, message);
}

function nextDay(date) {
  const value = new Date(date + 'T00:00:00Z');
  value.setUTCDate(value.getUTCDate() + 1);
  return dateOnly(value.toISOString().slice(0, 10));
}

export class CustomerService {
  constructor(db, scope, { clock = Date.now } = {}) {
    this.db = db;
    this.scope = scope;
    this.clock = clock;
    this.workspaceId = scope.workspaceId;
    this.repository = new CustomerRepository(db, this.workspaceId);
  }

  today() {
    return businessDate(this.clock(), config.businessTimeZone);
  }

  now() {
    return new Date(this.clock()).toISOString();
  }

  transaction(action) {
    return this.db.transaction(action).immediate();
  }

  // Only the booth that manages the customer today can read private details or modify it.
  requireCustomer(id) {
    const customerId = positiveId(id);
    const customer = this.repository.customer(customerId);
    const membership = this.repository.membership(customerId, this.today());
    if (!customer || !membership || membership.booth_id !== this.scope.boothId) throw notFound();
    return customer;
  }

  requireTerritory(id, { allowOtherBooth = false } = {}) {
    const territory = this.repository.territory(positiveId(id));
    if (!territory || (!allowOtherBooth && territory.booth_id !== this.scope.boothId)) throw notFound();
    if (!territory.active || !territory.booth_active) {
      throw rule('TERRITORY_INACTIVE', 'Select an active territory in an active booth.');
    }
    return territory;
  }

  customerView(customer, date) {
    const membership = this.repository.membership(customer.id, date);
    const quantity = this.repository.quantityAt(customer.id, date);
    const active = this.repository.periods(customer.id).some(period =>
      period.active_from <= date && (period.active_until === null || period.active_until >= date));
    return {
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      territoryId: membership?.territory_id ?? null,
      territoryName: membership?.territory_name ?? null,
      active,
      activeFrom: customer.active_from,
      activeUntil: customer.active_until,
      currentQuantityMl: quantity?.quantity_ml ?? null,
      currentPacketItems: quantity?.composition_mode === 'packets' ? this.repository.packets(quantity.id) : null,
    };
  }

  list(query = {}) {
    fields(query, [], ['territoryId', 'status', 'search', 'date']);
    const date = query.date === undefined ? this.today() : dateOnly(query.date);
    const status = query.status ?? 'active';
    if (!['active', 'inactive', 'all'].includes(status)) throw invalid('Invalid customer status.');
    let territoryId;
    if (query.territoryId !== undefined) {
      territoryId = positiveId(query.territoryId);
      const territory = this.repository.territory(territoryId);
      if (!territory || territory.booth_id !== this.scope.boothId) throw notFound();
    }
    const search = query.search === undefined ? '' : text(query.search, 'Search', 0, 100);
    const normalized = search.trim().replace(/\s+/g, ' ').toLowerCase();
    const reference = /^cus-\d+$/i.test(normalized) ? Number(normalized.slice(4)) : null;
    return this.repository.directory(this.scope.boothId, date)
      .filter(customer => territoryId === undefined || customer.applicable_territory_id === territoryId)
      .filter(customer => status === 'all' || Boolean(customer.in_service) === (status === 'active'))
      .filter(customer => {
        if (reference !== null) return customer.id === reference;
        const name = customer.name.trim().replace(/\s+/g, ' ').toLowerCase();
        const phone = (customer.phone ?? '').replace(/ /g, '');
        return !normalized || name.includes(normalized) || phone.includes(normalized.replace(/ /g, ''));
      })
      .map(customer => this.customerView(customer, date));
  }

  // Packet volume and product identity come from the server's own catalogue, never the request.
  resolvePackets(items) {
    if (!Array.isArray(items) || items.length === 0 || items.length > 100000) {
      throw invalid('Select at least one milk packet.');
    }
    const presetIds = new Set();
    const packets = [];
    let quantityMl = 0;
    for (const item of items) {
      fields(item, ['presetId', 'quantityCount']);
      const presetId = integer(item.presetId, 1);
      const quantityCount = integer(item.quantityCount, 1, 1000);
      if (presetIds.has(presetId)) throw invalid('Each packet preset may be selected only once.');
      presetIds.add(presetId);
      const preset = this.db.prepare(`SELECT * FROM return_product_presets
        WHERE workspace_id = ? AND id = ?`).get(this.workspaceId, presetId);
      if (!preset) throw notFound();
      if (!preset.active || preset.retired_at !== null) throw invalid('Select an active packet preset.');
      quantityMl += preset.pack_size_ml * quantityCount;
      if (quantityMl > 100000) throw invalid('Total regular quantity must not exceed 100000 ml.');
      packets.push({ presetId, quantityCount, productName: preset.product_name, unitVolumeMl: preset.pack_size_ml });
    }
    return { packets, quantityMl };
  }

  insertQuantity(customerId, date, requirement, timestamp) {
    const historyId = Number(this.db.prepare(`
      INSERT INTO customer_quantity_history (workspace_id, customer_id, quantity_ml,
        composition_mode, effective_from, created_at) VALUES (?, ?, ?, 'packets', ?, ?)
    `).run(this.workspaceId, customerId, requirement.quantityMl, date, timestamp).lastInsertRowid);
    const insertPacket = this.db.prepare(`
      INSERT INTO customer_quantity_packets (workspace_id, quantity_history_id, product_preset_id,
        product_name_snapshot, unit_volume_ml, quantity_count) VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const packet of requirement.packets) {
      insertPacket.run(this.workspaceId, historyId, packet.presetId, packet.productName, packet.unitVolumeMl, packet.quantityCount);
    }
  }

  assertEditableRounds(rounds, code = 'DATE_NOT_ALLOWED') {
    if (rounds.some(round => round.status !== 'draft')) {
      if (code === 'TRANSFER_DATE_LOCKED') throw rule(code, 'A submitted or reopened round locks the selected date.');
      throw dateConflict(code, 'A submitted or reopened round locks the selected date.');
    }
  }

  refreshRounds(rounds, timestamp) {
    for (const round of rounds) {
      // A scheduled transfer can affect both booths. Inactive booths remain read-only.
      const booth = this.db.prepare('SELECT active FROM booths WHERE workspace_id = ? AND id = ?')
        .get(this.workspaceId, round.booth_id);
      if (!booth?.active) throw notFound();
      refreshDraftRoster(this.db, round, this.today(), timestamp);
    }
  }

  create(body) {
    fields(body, ['name', 'territoryId', 'activeFrom', 'packetItems'], ['phone']);
    const name = text(body.name, 'Customer name', 1, 80);
    const phone = normalizePhone(body.phone);
    const date = dateOnly(body.activeFrom);
    return this.transaction(() => {
      const territory = this.requireTerritory(body.territoryId);
      const requirement = this.resolvePackets(body.packetItems);
      const rounds = this.repository.affectedRounds(0, date, [territory.id]);
      this.assertEditableRounds(rounds);
      const timestamp = this.now();
      const customerId = Number(this.db.prepare(`
        INSERT INTO customers (workspace_id, name, phone, territory_id, active_from, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(this.workspaceId, name, phone, territory.id, date, timestamp, timestamp).lastInsertRowid);
      this.db.prepare(`INSERT INTO customer_territory_history
        (workspace_id, customer_id, territory_id, effective_from, created_at) VALUES (?, ?, ?, ?, ?)`)
        .run(this.workspaceId, customerId, territory.id, date, timestamp);
      this.db.prepare(`INSERT INTO customer_active_periods
        (workspace_id, customer_id, active_from, created_at) VALUES (?, ?, ?, ?)`)
        .run(this.workspaceId, customerId, date, timestamp);
      this.insertQuantity(customerId, date, requirement, timestamp);
      this.refreshRounds(rounds, timestamp);
      // Return the actual business-date view; do not pretend a future registration is active now.
      return this.customerView(this.repository.customer(customerId), this.today());
    });
  }

  update(id, body) {
    patch(body, ['name', 'phone']);
    return this.transaction(() => {
      const customer = this.requireCustomer(id);
      const name = Object.hasOwn(body, 'name') ? text(body.name, 'Customer name', 1, 80) : customer.name;
      const phone = Object.hasOwn(body, 'phone') ? normalizePhone(body.phone) : customer.phone;
      this.db.prepare('UPDATE customers SET name = ?, phone = ?, updated_at = ? WHERE workspace_id = ? AND id = ?')
        .run(name, phone, this.now(), this.workspaceId, customer.id);
      return this.customerView(this.repository.customer(customer.id), this.today());
    });
  }

  quantityHistory(id) {
    const customer = this.requireCustomer(id);
    return this.repository.quantities(customer.id).map(history => ({
      id: history.id,
      quantityMl: history.quantity_ml,
      effectiveFrom: history.effective_from,
      effectiveTo: history.effective_to,
      compositionMode: history.composition_mode,
      packetItems: history.composition_mode === 'packets' ? this.repository.packets(history.id) : null,
    }));
  }

  changeQuantity(id, body) {
    fields(body, ['effectiveFrom', 'packetItems']);
    const date = dateOnly(body.effectiveFrom);
    return this.transaction(() => {
      const customer = this.requireCustomer(id);
      const latest = this.repository.quantities(customer.id).at(-1);
      if (!latest || latest.effective_to !== null || date <= latest.effective_from) {
        throw dateConflict('QTY_EFFECTIVE_DATE_LOCKED', 'Choose a date after the latest quantity history start.');
      }
      const requirement = this.resolvePackets(body.packetItems);
      const rounds = this.repository.affectedRounds(customer.id, date);
      this.assertEditableRounds(rounds, 'QTY_EFFECTIVE_DATE_LOCKED');
      const timestamp = this.now();
      this.db.prepare('UPDATE customer_quantity_history SET effective_to = ? WHERE workspace_id = ? AND id = ?')
        .run(previousDay(date), this.workspaceId, latest.id);
      this.insertQuantity(customer.id, date, requirement, timestamp);
      this.db.prepare('UPDATE customers SET updated_at = ? WHERE workspace_id = ? AND id = ?')
        .run(timestamp, this.workspaceId, customer.id);
      this.refreshRounds(rounds, timestamp);
      return this.quantityHistory(customer.id);
    });
  }

  servicePeriods(customerId) {
    return this.repository.periods(customerId).map(period => ({
      id: period.id, activeFrom: period.active_from, activeUntil: period.active_until,
    }));
  }

  history(id) {
    const customer = this.requireCustomer(id);
    const current = this.repository.membership(customer.id, this.today());
    const scheduled = this.db.prepare(`SELECT h.*, t.name AS territory_name, t.booth_id
      FROM customer_territory_history h JOIN territories t ON t.workspace_id = h.workspace_id AND t.id = h.territory_id
      WHERE h.workspace_id = ? AND h.customer_id = ? AND h.effective_from > ?
      ORDER BY h.effective_from LIMIT 1`).get(this.workspaceId, customer.id, this.today());
    const membershipView = row => row ? {
      territoryId: row.territory_id, territoryName: row.territory_name,
      boothId: row.booth_id, effectiveFrom: row.effective_from,
    } : null;
    return { currentMembership: membershipView(current), scheduledMembership: membershipView(scheduled),
      servicePeriods: this.servicePeriods(customer.id) };
  }

  deactivate(id, body) {
    fields(body, ['lastDeliveryDate', 'confirm']);
    requireConfirmation(body.confirm);
    const date = dateOnly(body.lastDeliveryDate);
    return this.transaction(() => {
      const customer = this.requireCustomer(id);
      const open = this.repository.periods(customer.id).find(period => period.active_until === null);
      if (!open || date < open.active_from || open.active_from > this.today()) {
        throw rule('DATE_NOT_ALLOWED', 'Select a last delivery date in the open service period.');
      }
      const rounds = this.repository.affectedRounds(customer.id, nextDay(date));
      this.assertEditableRounds(rounds);
      const timestamp = this.now();
      this.db.prepare('UPDATE customer_active_periods SET active_until = ? WHERE workspace_id = ? AND id = ?')
        .run(date, this.workspaceId, open.id);
      this.db.prepare(`UPDATE customers SET active = 0, active_until = ?, deactivated_at = ?, updated_at = ?
        WHERE workspace_id = ? AND id = ?`).run(date, timestamp, timestamp, this.workspaceId, customer.id);
      this.refreshRounds(rounds, timestamp);
      return this.customerView(this.repository.customer(customer.id), this.today());
    });
  }

  reactivate(id, body) {
    fields(body, ['reactivationDate', 'confirm']);
    requireConfirmation(body.confirm);
    const date = dateOnly(body.reactivationDate);
    return this.transaction(() => {
      const customer = this.requireCustomer(id);
      const periods = this.repository.periods(customer.id);
      if (periods.some(period => period.active_until === null)) {
        throw rule('CUSTOMER_ALREADY_ACTIVE', 'The customer already has an open service period.');
      }
      const last = periods.at(-1);
      if (!last || date < this.today() || date <= last.active_until || last.active_until >= this.today()) {
        throw dateConflict('DATE_NOT_ALLOWED', 'Choose a date after the previous service period and on or after today.');
      }
      const membership = this.repository.membership(customer.id, date);
      if (!membership) throw notFound();
      // If a transfer is already scheduled, the applicable destination must also be active.
      this.requireTerritory(membership.territory_id, { allowOtherBooth: true });
      const rounds = this.repository.affectedRounds(customer.id, date);
      this.assertEditableRounds(rounds);
      const timestamp = this.now();
      this.db.prepare(`INSERT INTO customer_active_periods (workspace_id, customer_id, active_from, created_at)
        VALUES (?, ?, ?, ?)`).run(this.workspaceId, customer.id, date, timestamp);
      this.db.prepare(`UPDATE customers SET active = 1, active_until = NULL, deactivated_at = NULL, updated_at = ?
        WHERE workspace_id = ? AND id = ?`).run(timestamp, this.workspaceId, customer.id);
      this.refreshRounds(rounds, timestamp);
      return { customer: this.customerView(this.repository.customer(customer.id), this.today()),
        servicePeriods: this.servicePeriods(customer.id) };
    });
  }

  transfer(id, body) {
    fields(body, ['toTerritoryId', 'effectiveFrom', 'confirm']);
    requireConfirmation(body.confirm);
    const date = dateOnly(body.effectiveFrom);
    return this.transaction(() => {
      const customer = this.requireCustomer(id);
      const source = this.repository.membership(customer.id, this.today());
      const destination = this.requireTerritory(body.toTerritoryId, { allowOtherBooth: true });
      const open = this.db.prepare(`SELECT * FROM customer_territory_history
        WHERE workspace_id = ? AND customer_id = ? AND effective_to IS NULL`).get(this.workspaceId, customer.id);
      if (!open || open.id !== source.id || date < this.today() || date <= open.effective_from) {
        throw rule('TRANSFER_DATE_LOCKED', 'Choose a valid date after the latest membership start; only one scheduled transfer is allowed.');
      }
      if (destination.id === source.territory_id) throw rule('TERRITORY_UNCHANGED', 'Select a different territory.');
      const rounds = this.repository.affectedRounds(customer.id, date, [destination.id]);
      this.assertEditableRounds(rounds, 'TRANSFER_DATE_LOCKED');
      const absence = this.db.prepare(`SELECT e.id FROM daily_customer_entries e JOIN daily_rounds r
        ON r.workspace_id = e.workspace_id AND r.id = e.daily_round_id
        WHERE e.workspace_id = ? AND e.customer_id = ? AND r.delivery_date >= ? LIMIT 1`)
        .get(this.workspaceId, customer.id, date);
      if (absence) throw rule('DRAFT_ABSENCE_CONFLICT', 'A saved absence prevents transfer on that date.');
      const timestamp = this.now();
      this.db.prepare('UPDATE customer_territory_history SET effective_to = ? WHERE workspace_id = ? AND id = ?')
        .run(previousDay(date), this.workspaceId, open.id);
      this.db.prepare(`INSERT INTO customer_territory_history
        (workspace_id, customer_id, territory_id, effective_from, created_at) VALUES (?, ?, ?, ?, ?)`)
        .run(this.workspaceId, customer.id, destination.id, date, timestamp);
      this.db.prepare('UPDATE customers SET territory_id = ?, updated_at = ? WHERE workspace_id = ? AND id = ?')
        .run(destination.id, timestamp, this.workspaceId, customer.id);
      this.refreshRounds(rounds, timestamp);
      return { customer: this.customerView(this.repository.customer(customer.id), this.today()),
        effectiveFrom: date, destinationBoothId: destination.booth_id, destinationTerritoryId: destination.id };
    });
  }
}
