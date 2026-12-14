import { fields, integer, bool, rule } from '../utils/masterValidation.js';
import { invalid, text } from '../utils/authValidation.js';
import { notFound } from './accessPolicy.js';

export function totalMl(items) {
  const total = items.reduce((sum, item) => sum + item.lineTotalMl, 0);
  return integer(total, 0);
}

function packetLine(snapshot, quantityCount) {
  return {
    presetId: snapshot.presetId,
    productName: snapshot.productName,
    unitVolumeMl: snapshot.unitVolumeMl,
    quantityCount,
    lineTotalMl: integer(snapshot.unitVolumeMl * quantityCount, 1),
  };
}

function packetSelections(value, { max = 1000, nonempty = false } = {}) {
  if (!Array.isArray(value) || (nonempty && value.length === 0)) {
    throw invalid('Supply a packet selection array.');
  }
  const seen = new Set();
  return value.map(item => {
    fields(item, ['presetId', 'quantityCount']);
    const presetId = integer(item.presetId, 1);
    const quantityCount = integer(item.quantityCount, 1, max);
    if (seen.has(presetId)) throw invalid('Duplicate packet selection.');
    seen.add(presetId);
    return { presetId, quantityCount };
  });
}

// Aggregate the actual undelivered packets, not merely their combined volume.
export function absencePool(entries) {
  const pool = new Map();
  for (const entry of entries) {
    for (const packet of entry.packetItems) {
      const previous = pool.get(packet.presetId);
      const count = integer((previous?.quantityCount ?? 0) + packet.quantityCount, 1);
      pool.set(packet.presetId, packetLine(packet, count));
    }
  }
  return pool;
}

export function expectedPackets(entries, extraSaleItems) {
  const pool = absencePool(entries);
  for (const sale of extraSaleItems) {
    const available = pool.get(sale.presetId);
    if (!available || sale.quantityCount > available.quantityCount) return null;
    const remaining = available.quantityCount - sale.quantityCount;
    if (remaining === 0) pool.delete(sale.presetId);
    else pool.set(sale.presetId, packetLine(available, remaining));
  }
  return [...pool.values()].sort((a, b) => a.presetId - b.presetId);
}

// expectedPackets returns counts ordered by preset ID, or null for an invalid sale.
export function sameExpectedPackets(first, second) {
  if (first === null || second === null) return first === second;
  return first.length === second.length && first.every((packet, index) =>
    packet.presetId === second[index].presetId && packet.quantityCount === second[index].quantityCount);
}

export class RoundPacketService {
  constructor(db, repository, round, { historicalCorrection = false } = {}) {
    this.db = db;
    this.repository = repository;
    this.round = round;
    this.historicalCorrection = historicalCorrection;
    this.args = repository.childArgs(round);
  }

  currentEntries() {
    return this.repository.absences(this.round).map(entry => ({
      customerId: entry.customer_id,
      regularQuantityMl: entry.regular_quantity_ml_snapshot,
      packetItems: this.repository.absencePackets(this.round, entry.customer_id),
    }));
  }

  validateEntries(input) {
    if (!Array.isArray(input)) throw invalid('Entries must be an array.');
    const roster = new Map(this.repository.roster(this.round).map(customer => [customer.customerId, customer]));
    const seen = new Set();
    return input.map(entry => {
      fields(entry, ['customerId', 'packetItems']);
      const customerId = integer(entry.customerId, 1);
      if (seen.has(customerId)) throw invalid('Duplicate customer entry.');
      seen.add(customerId);
      const customer = roster.get(customerId);
      if (!customer) {
        // A foreign customer is indistinguishable from a missing customer.
        const membership = this.db.prepare(`
          SELECT customer.id FROM customers customer
          JOIN customer_territory_history history ON history.workspace_id = customer.workspace_id
            AND history.customer_id = customer.id
          JOIN territories territory ON territory.workspace_id = history.workspace_id
            AND territory.id = history.territory_id
          WHERE customer.workspace_id = ? AND customer.id = ? AND territory.booth_id = ?
            AND history.effective_from <= ?
            AND (history.effective_to IS NULL OR history.effective_to >= ?)
        `).get(this.round.workspace_id, customerId, this.round.booth_id,
          this.round.delivery_date, this.round.delivery_date);
        if (!membership) throw notFound();
        throw rule('CUSTOMER_NOT_ELIGIBLE', 'Customer is not in this round roster.');
      }
      const regular = this.repository.regularPackets(this.round, customerId);
      const packets = packetSelections(entry.packetItems, { nonempty: true }).map(selection => {
        if (!this.repository.preset(selection.presetId)) throw notFound();
        const snapshot = regular.find(item => item.presetId === selection.presetId);
        if (!snapshot || selection.quantityCount > snapshot.quantityCount) {
          throw rule('ABSENCE_EXCEEDS_REGULAR', 'Undelivered packets exceed the regular requirement.');
        }
        return packetLine(snapshot, selection.quantityCount);
      });
      return { customerId, regularQuantityMl: customer.regularQuantityMl, packetItems: packets };
    });
  }

  validateExtraSales(input, entries) {
    const pool = absencePool(entries);
    return packetSelections(input, { max: Number.MAX_SAFE_INTEGER }).map(selection => {
      if (!this.repository.preset(selection.presetId)) throw notFound();
      const available = pool.get(selection.presetId);
      if (!available || selection.quantityCount > available.quantityCount) {
        throw rule('EXTRA_SALE_EXCEEDS_UNDELIVERED', 'Extra sales exceed the available undelivered packets.');
      }
      return packetLine(available, selection.quantityCount);
    });
  }

  validateReturns(input) {
    return packetSelections(input).map(selection => {
      const preset = this.repository.preset(selection.presetId);
      if (!preset) throw notFound();
      const historicalPreset = this.historicalCorrection && (
        this.repository.returns(this.round).some(item => item.presetId === preset.id) ||
        this.db.prepare(`
          SELECT 1 FROM daily_round_customer_packets
          WHERE workspace_id = ? AND daily_round_id = ? AND product_preset_id = ?
          LIMIT 1
        `).get(...this.args, preset.id)
      );
      if ((!preset.active || preset.retired_at !== null) && !historicalPreset) {
        throw rule('PRESET_INACTIVE', 'Select an active return preset.');
      }
      return packetLine({ presetId: preset.id, productName: preset.product_name,
        unitVolumeMl: preset.pack_size_ml }, selection.quantityCount);
    });
  }

  // Omitted sections are preserved. An empty return list alone is not an explicit zero.
  proposedState(body) {
    const entries = Object.hasOwn(body, 'entries') ? this.validateEntries(body.entries) : this.currentEntries();
    const extraSales = Object.hasOwn(body, 'extraSaleItems')
      ? this.validateExtraSales(body.extraSaleItems, entries) : this.repository.extraSales(this.round);
    let returns = Object.hasOwn(body, 'returnItems')
      ? this.validateReturns(body.returnItems) : this.repository.returns(this.round);
    let returnEntered = Boolean(this.round.return_entered);
    if (Object.hasOwn(body, 'returnItems')) returnEntered = returns.length > 0;
    if (Object.hasOwn(body, 'returnEntered')) {
      returnEntered = bool(body.returnEntered);
      if (!returnEntered && returns.length) {
        if (Object.hasOwn(body, 'returnItems')) throw invalid('Return lines require returnEntered=true.');
        returns = [];
      }
    }
    const note = Object.hasOwn(body, 'extraSalesNote')
      ? (body.extraSalesNote === null ? null : text(body.extraSalesNote, 'Extra sales note', 0, 200))
      : this.round.extra_sales_note;
    return { entries, extraSales, returns, returnEntered, note };
  }

  replaceAbsences(entries, timestamp) {
    this.db.prepare('DELETE FROM daily_absence_packets WHERE workspace_id = ? AND daily_round_id = ?').run(...this.args);
    this.db.prepare('DELETE FROM daily_customer_entries WHERE workspace_id = ? AND daily_round_id = ?').run(...this.args);
    const insertEntry = this.db.prepare(`
      INSERT INTO daily_customer_entries (workspace_id, daily_round_id, customer_id,
        regular_quantity_ml_snapshot, undelivered_ml, absence_type, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertPacket = this.db.prepare(`
      INSERT INTO daily_absence_packets (workspace_id, daily_round_id, customer_id, product_preset_id, quantity_count)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const entry of entries) {
      const undeliveredMl = totalMl(entry.packetItems);
      const absenceType = undeliveredMl === entry.regularQuantityMl ? 'full' : 'partial';
      insertEntry.run(...this.args, entry.customerId, entry.regularQuantityMl, undeliveredMl,
        absenceType, timestamp, timestamp);
      for (const packet of entry.packetItems) {
        insertPacket.run(...this.args, entry.customerId, packet.presetId, packet.quantityCount);
      }
    }
  }

  replaceExtraSales(items) {
    this.db.prepare('DELETE FROM daily_extra_sale_items WHERE workspace_id = ? AND daily_round_id = ?').run(...this.args);
    const insert = this.db.prepare(`
      INSERT INTO daily_extra_sale_items (workspace_id, daily_round_id, product_preset_id,
        product_name_snapshot, unit_volume_ml, quantity_count) VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const item of items) {
      insert.run(...this.args, item.presetId, item.productName, item.unitVolumeMl, item.quantityCount);
    }
  }

  replaceReturns(items) {
    this.db.prepare('DELETE FROM daily_return_items WHERE workspace_id = ? AND daily_round_id = ?').run(...this.args);
    const insert = this.db.prepare(`
      INSERT INTO daily_return_items (workspace_id, daily_round_id, line_no, product_preset_id,
        product_name_snapshot, unit_volume_ml, quantity_count, line_total_ml)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    items.forEach((item, index) => insert.run(...this.args, index + 1, item.presetId,
      item.productName, item.unitVolumeMl, item.quantityCount, item.lineTotalMl));
  }
}
