import { config } from '../config/index.js';
import { withTransaction } from '../db/transaction.js';
import { RoundRepository } from '../repositories/roundRepository.js';
import { CustomerRepository } from '../repositories/customerRepository.js';
import { AppError } from '../utils/errors.js';
import { businessDate, dateOnly, positiveId, invalid } from '../utils/authValidation.js';
import { fields, integer, rule } from '../utils/masterValidation.js';
import { AccessPolicy, forbiddenTerritory, notFound } from './accessPolicy.js';
import { refreshDraftRoster } from './draftRosterService.js';
import { RoundPacketService, expectedPackets, sameExpectedPackets, totalMl } from './roundPacketService.js';

const editableSections = ['entries', 'extraSaleItems', 'extraSalesNote', 'returnItems', 'returnEntered'];
const dateError = () => new AppError('DATE_NOT_ALLOWED', 409, 'Only the current business date can be edited.');
const locked = () => new AppError('ROUND_LOCKED', 409, 'This round is locked.');
const stateError = () => new AppError('ROUND_STATE_INVALID', 409, 'Only a draft can be submitted.');

function daysBefore(date, days) {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() - days);
  return result.toISOString().slice(0, 10);
}

function publicRound(round, actors) {
  return {
    id: round.id,
    territoryId: round.territory_id,
    deliveryDate: round.delivery_date,
    linemanUserId: round.lineman_user_id,
    createdByUserId: round.created_by_user_id,
    submittedByUserId: round.submitted_by_user_id,
    ...actors,
    status: round.status,
    quantityMode: round.quantity_mode,
    rowVersion: round.row_version,
    allocatedMl: round.allocated_ml,
    totalUndeliveredMl: round.total_undelivered_ml,
    extraSalesMl: round.extra_sales_ml,
    extraSalesNote: round.extra_sales_note,
    expectedReturnMl: round.expected_return_ml,
    returnEntered: Boolean(round.return_entered),
    returnRecheckRequired: Boolean(round.return_recheck_required),
    actualReturnMl: round.actual_return_ml,
    differenceMl: round.difference_ml,
    reconciliationStatus: round.reconciliation_status,
    submittedAt: round.submitted_at,
    reopenedAt: round.reopened_at,
    correctedAt: round.corrected_at,
  };
}

function issue(code, message, field) {
  return { code, message, ...(field ? { field } : {}) };
}

export class DailyRoundService {
  constructor(db, user, scope, { clock = Date.now } = {}) {
    this.db = db;
    this.user = user;
    this.scope = user.role === 'owner' ? scope : { workspaceId: user.workspaceId, boothId: user.boothId };
    if (!this.scope || this.scope.workspaceId !== user.workspaceId || !this.scope.boothId) throw notFound();
    this.repository = new RoundRepository(db, this.scope);
    this.customers = new CustomerRepository(db, this.scope.workspaceId);
    this.clock = clock;
  }

  today() {
    return businessDate(this.clock(), config.businessTimeZone);
  }

  timestamp() {
    return new Date(this.clock()).toISOString();
  }

  readDate(value) {
    const date = dateOnly(value);
    if (date > this.today()) throw invalid('Future dates are not available.');
    return date;
  }

  boothActive() {
    const booth = this.db.prepare(`SELECT active FROM booths WHERE workspace_id = ? AND id = ?`)
      .get(this.scope.workspaceId, this.scope.boothId);
    return booth?.active === 1;
  }

  territory(territoryId) {
    const territory = this.repository.territory(positiveId(territoryId));
    if (!territory) throw notFound();
    return territory;
  }

  authorize(territory, date, round, write = false) {
    // Historical responsibility is immutable, even after today's assignment changes.
    if (this.user.role === 'lineman') {
      if (!write && date < daysBefore(this.today(), 92)) throw forbiddenTerritory();
      if (round && round.lineman_user_id !== this.user.id) throw forbiddenTerritory();
      if (!write && round && date < this.today()) {
        return;
      }
      new AccessPolicy(this.db).territory(this.user, {
        territoryId: territory.id, date, write, historical: date < this.today(),
      });
    }
    if (write && (!territory.active || !this.boothActive())) throw notFound();
    if (!round && (!territory.active || !this.boothActive())) throw notFound();
  }

  assignment(territoryId, date) {
    const assignments = this.repository.assignments(territoryId, date);
    return assignments.length === 1 && assignments[0].lineman_active === 1 ? assignments[0] : null;
  }

  previewCustomers(territoryId, date) {
    const rows = this.customers.eligibleCustomers(territoryId, date);
    const historyIds = rows.map(row => row.quantity_history_id).filter(Boolean);
    const packetsByHistory = this.customers.packetsByHistory(historyIds);
    return rows.map(customer => {
      const packets = customer.composition_mode === 'packets' && customer.quantity_history_id
        ? (packetsByHistory.get(customer.quantity_history_id) ?? [])
        : null;
      const verified = Boolean(packets?.length) && totalMl(packets) === customer.quantity_ml;
      return {
        customerId: customer.id,
        name: customer.name,
        regularQuantityMl: customer.quantity_ml ?? null,
        regularPacketItems: verified ? packets : null,
        entry: null,
      };
    });
  }

  preview(territory, date) {
    const customers = this.previewCustomers(territory.id, date);
    const issues = [];
    if (customers.some(customer => customer.regularPacketItems === null)) {
      issues.push(issue('PACKET_REQUIREMENT_MISSING', 'Verify every eligible customer packet requirement.'));
    }
    if (!this.assignment(territory.id, date)) issues.push(issue('TERRITORY_UNASSIGNED', 'Assign an active deliveryman.'));
    const canEdit = date === this.today() && territory.active === 1 && this.boothActive() && issues.length === 0;
    return { state: 'not_started', round: null, customers, extraSaleItems: [],
      expectedPacketItems: [], returnItems: [], issues,
      permissions: { canEdit, canSubmit: false, canReopen: false, canCorrect: false } };
  }

  snapshotCustomers(round) {
    const packetMode = round.quantity_mode === 'packets';
    const entries = new Map(this.repository.absences(round).map(entry => [entry.customer_id, entry]));
    const regularMap = packetMode ? this.repository.allRegularPackets(round) : null;
    const absenceMap = packetMode ? this.repository.allAbsencePackets(round) : null;
    let roster = this.repository.roster(round);
    if (!packetMode) {
      // Legacy rounds may not contain a complete roster. Do not reconstruct history from today's customers.
      const knownIds = new Set(roster.map(customer => customer.customerId));
      roster = [...roster, ...[...entries.values()].filter(entry => !knownIds.has(entry.customer_id))
        .map(entry => ({ customerId: entry.customer_id, name: entry.name,
          regularQuantityMl: entry.regular_quantity_ml_snapshot }))];
    }
    return roster.map(customer => {
      const absence = entries.get(customer.customerId);
      const entry = absence ? {
        undeliveredMl: absence.undelivered_ml,
        absenceType: absence.absence_type,
        deliveredMl: absence.regular_quantity_ml_snapshot - absence.undelivered_ml,
        packetItems: packetMode ? (absenceMap.get(customer.customerId) ?? []) : null,
      } : null;
      return { ...customer, regularPacketItems: packetMode ? (regularMap.get(customer.customerId) ?? []) : null, entry };
    });
  }

  roundActors(round) {
    const account = this.db.prepare(`
      SELECT role, display_name
      FROM users
      WHERE workspace_id = ? AND id = ?
        AND (role = 'owner' OR booth_id = ?)
    `);
    const assigned = account.get(round.workspace_id, round.lineman_user_id, round.booth_id);
    const actor = account.get(round.workspace_id, round.submitted_by_user_id, round.booth_id);
    return {
      linemanName: assigned?.display_name ?? null,
      submittedByOwner: actor?.role === 'owner',
      submittedByName: actor?.role === 'owner' && this.user.role !== 'owner'
        ? 'Owner' : actor?.display_name ?? null,
    };
  }

  state(round, territory) {
    const packetMode = round.quantity_mode === 'packets';
    const customers = this.snapshotCustomers(round);
    const extraSaleItems = packetMode ? this.repository.extraSales(round) : null;
    const entries = customers.filter(customer => customer.entry).map(customer => customer.entry);
    const expectedPacketItems = packetMode ? expectedPackets(entries, extraSaleItems) : null;
    const issues = [];
    if (!packetMode) issues.push(issue('PACKET_REQUIREMENT_MISSING', 'Legacy packet composition is unknown.'));
    if (packetMode && expectedPacketItems === null) {
      issues.push(issue('EXTRA_SALE_EXCEEDS_UNDELIVERED', 'Correct extra sales to match the undelivered packet pool.', 'extraSaleItems'));
    }
    if (!round.return_entered) issues.push(issue('RETURN_NOT_ENTERED', 'Record actual returns or explicitly select no return.', 'returnItems'));
    if (round.return_entered && round.return_recheck_required) {
      issues.push(issue('RETURN_RECHECK_REQUIRED', 'Expected returns changed. Reconfirm actual returned milk before submitting.', 'returnItems'));
    }
    const canEdit = packetMode && round.status === 'draft' && round.delivery_date === this.today()
      && territory.active === 1 && this.boothActive() && Boolean(this.assignment(territory.id, round.delivery_date));
    const ownerCanReview = this.user.role === 'owner' && this.boothActive();
    return { state: round.status, round: publicRound(round, this.roundActors(round)), customers,
      extraSaleItems, expectedPacketItems, returnItems: this.repository.returns(round), issues,
      permissions: { canEdit, canSubmit: canEdit && issues.length === 0,
        canReopen: ownerCanReview && round.status === 'submitted',
        canCorrect: ownerCanReview && round.status === 'reopened' } };
  }

  byDate(query) {
    fields(query, ['territoryId', 'date']);
    return this.db.transaction(() => {
      const territory = this.territory(query.territoryId);
      const date = this.readDate(query.date);
      const round = this.repository.findByDate(territory.id, date);
      this.authorize(territory, date, round);
      return round ? this.state(round, territory) : this.preview(territory, date);
    })();
  }

  byId(roundId) {
    return this.db.transaction(() => {
      const round = this.repository.findById(positiveId(roundId));
      if (!round) throw notFound();
      const territory = this.territory(round.territory_id);
      this.authorize(territory, this.readDate(round.delivery_date), round);
      return this.state(round, territory);
    })();
  }

  create(body) {
    fields(body, ['territoryId', 'date']);
    return withTransaction(this.db, () => {
      const territory = this.territory(body.territoryId);
      const date = dateOnly(body.date);
      const existing = this.repository.findByDate(territory.id, date);
      this.authorize(territory, date, existing, true);
      if (date !== this.today()) throw dateError();
      if (existing) throw new AppError('CONFLICT_DUPLICATE', 409, 'A round already exists.', { roundId: existing.id });
      const assignment = this.assignment(territory.id, date);
      if (!assignment) throw rule('TERRITORY_UNASSIGNED', 'Assign an active deliveryman first.');
      const timestamp = this.timestamp();
      const result = this.db.prepare(`
        INSERT INTO daily_rounds (workspace_id, booth_id, territory_id, delivery_date,
          lineman_user_id, allocated_ml, quantity_mode, created_by_user_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 0, 'packets', ?, ?, ?)
      `).run(this.scope.workspaceId, this.scope.boothId, territory.id, date,
        assignment.lineman_user_id, this.user.id, timestamp, timestamp);
      const round = this.repository.findById(Number(result.lastInsertRowid));
      // Reuse the same roster builder as customer administration. An incomplete requirement rolls back the entire create.
      refreshDraftRoster(this.db, round, date, timestamp);
      // A newly created round begins at version 1; subsequent edits increment it.
      this.db.prepare('UPDATE daily_rounds SET row_version = 1 WHERE workspace_id = ? AND booth_id = ? AND id = ?')
        .run(this.scope.workspaceId, this.scope.boothId, round.id);
      return this.state(this.repository.findById(round.id), territory);
    });
  }

  editableRound(roundId, version, submitting = false) {
    const round = this.repository.findById(positiveId(roundId));
    if (!round) throw notFound();
    const territory = this.territory(round.territory_id);
    this.authorize(territory, round.delivery_date, round, true);
    if (round.status !== 'draft') throw submitting ? stateError() : locked();
    if (round.delivery_date !== this.today()) throw dateError();
    if (!this.assignment(territory.id, round.delivery_date)) throw rule('TERRITORY_UNASSIGNED', 'No active assignment.');
    integer(version, 1);
    if (version !== round.row_version) {
      throw new AppError('VERSION_CONFLICT', 409, 'Round changed. Reload before editing.', this.state(round, territory));
    }
    if (round.quantity_mode !== 'packets') throw rule('PACKET_REQUIREMENT_MISSING', 'Legacy drafts cannot be edited.');
    return { round, territory };
  }

  writeTotals(round, proposal, submitting = false) {
    const undeliveredMl = totalMl(proposal.entries.flatMap(entry => entry.packetItems));
    const extraSalesMl = totalMl(proposal.extraSales);
    const expected = expectedPackets(proposal.entries, proposal.extraSales);
    const expectedReturnMl = expected === null ? null : totalMl(expected);
    const actualReturnMl = proposal.returnEntered ? totalMl(proposal.returns) : null;
    const differenceMl = expectedReturnMl === null || actualReturnMl === null ? null : actualReturnMl - expectedReturnMl;
    const reconciliationStatus = differenceMl === null ? 'pending' : differenceMl === 0 ? 'matched' : 'mismatch';
    if (submitting) {
      if (expected === null) throw rule('EXTRA_SALE_EXCEEDS_UNDELIVERED', 'Correct extra sales before submitting.');
      if (!proposal.returnEntered) throw rule('RETURN_NOT_ENTERED', 'Enter actual returns before submitting.');
      if (round.return_recheck_required) throw rule('RETURN_RECHECK_REQUIRED', 'Reconfirm actual returned milk before submitting.');
    }
    const timestamp = this.timestamp();
    const recheckFlag = submitting ? 0 : Number(Boolean(proposal.returnRecheckRequired));
    const updated = this.db.prepare(`
      UPDATE daily_rounds SET total_undelivered_ml = ?, extra_sales_ml = ?, extra_sales_note = ?,
        expected_return_ml = ?, return_entered = ?, return_recheck_required = ?, actual_return_ml = ?, difference_ml = ?,
        reconciliation_status = ?, updated_at = ?, row_version = row_version + 1,
        status = ?, submitted_by_user_id = ?, submitted_at = ?
      WHERE workspace_id = ? AND booth_id = ? AND id = ? AND row_version = ? AND status = 'draft'
    `).run(undeliveredMl, extraSalesMl, proposal.note, expectedReturnMl, Number(proposal.returnEntered),
      recheckFlag, actualReturnMl, differenceMl, reconciliationStatus, timestamp, submitting ? 'submitted' : 'draft',
      submitting ? this.user.id : null, submitting ? timestamp : null,
      this.scope.workspaceId, this.scope.boothId, round.id, round.row_version);
    if (updated.changes !== 1) throw new Error('Concurrent round update.');
  }

  save(roundId, body) {
    fields(body, ['rowVersion'], editableSections);
    if (!editableSections.some(key => Object.hasOwn(body, key))) {
      throw invalid('Supply at least one round section to save.');
    }
    return withTransaction(this.db, () => {
      const { round, territory } = this.editableRound(roundId, body.rowVersion);
      const packets = new RoundPacketService(this.db, this.repository, round);
      const prevEntries = packets.currentEntries();
      const prevExtra = this.repository.extraSales(round);
      const prevExpected = expectedPackets(prevEntries, prevExtra);
      const proposal = packets.proposedState(body);
      const nextExpected = expectedPackets(proposal.entries, proposal.extraSales);
      const expectedChanged = !sameExpectedPackets(prevExpected, nextExpected)
        || (prevExpected === null && nextExpected === null && (Object.hasOwn(body, 'entries') || Object.hasOwn(body, 'extraSaleItems'))
          && JSON.stringify([prevEntries, prevExtra]) !== JSON.stringify([proposal.entries, proposal.extraSales]));
      const confirmsReturn = Object.hasOwn(body, 'returnItems') || body.returnEntered === true;
      proposal.returnRecheckRequired = !proposal.returnEntered ? false
        : confirmsReturn ? false
        : (Boolean(round.return_recheck_required) || expectedChanged);

      // Only explicitly changed sections are replaced; all writes roll back together.
      if (Object.hasOwn(body, 'entries')) packets.replaceAbsences(proposal.entries, this.timestamp());
      if (Object.hasOwn(body, 'extraSaleItems')) packets.replaceExtraSales(proposal.extraSales);
      if (Object.hasOwn(body, 'returnItems') || body.returnEntered === false) packets.replaceReturns(proposal.returns);
      this.writeTotals(round, proposal);
      return this.state(this.repository.findById(round.id), territory);
    });
  }

  assertRosterReady(round) {
    const expected = this.previewCustomers(round.territory_id, round.delivery_date);
    const actual = this.snapshotCustomers(round);
    const samePackets = (a, b) => JSON.stringify([...a].sort((x, y) => x.presetId - y.presetId))
      === JSON.stringify([...b].sort((x, y) => x.presetId - y.presetId));
    const valid = expected.length === actual.length && expected.every(customer => {
      const snapshot = actual.find(item => item.customerId === customer.customerId);
      return snapshot && customer.regularPacketItems !== null
        && customer.regularQuantityMl === snapshot.regularQuantityMl
        && samePackets(customer.regularPacketItems, snapshot.regularPacketItems);
    });
    if (!valid || totalMl(actual.flatMap(customer => customer.regularPacketItems)) !== round.allocated_ml) {
      throw rule('PACKET_REQUIREMENT_MISSING', 'Draft roster is not consistent with verified requirements.');
    }
  }

  submit(roundId, body) {
    fields(body, ['rowVersion', 'confirm']);
    return withTransaction(this.db, () => {
      const { round, territory } = this.editableRound(roundId, body.rowVersion, true);
      if (body.confirm !== true) throw invalid('Explicit confirmation is required.');
      this.assertRosterReady(round);
      const packets = new RoundPacketService(this.db, this.repository, round);
      const proposal = packets.proposedState({});
      // Recheck all saved packet selections using their original roster snapshots.
      proposal.entries = packets.validateEntries(proposal.entries.map(entry => ({ customerId: entry.customerId,
        packetItems: entry.packetItems.map(packet => ({ presetId: packet.presetId, quantityCount: packet.quantityCount })) })));
      proposal.extraSales = packets.validateExtraSales(proposal.extraSales.map(item => ({ presetId: item.presetId, quantityCount: item.quantityCount })), proposal.entries);
      const storedAbsences = this.repository.absences(round);
      if (proposal.entries.some(entry => {
        const saved = storedAbsences.find(row => row.customer_id === entry.customerId);
        const total = totalMl(entry.packetItems);
        return saved.undelivered_ml !== total || saved.regular_quantity_ml_snapshot !== entry.regularQuantityMl
          || saved.absence_type !== (total === entry.regularQuantityMl ? 'full' : 'partial');
      })) throw rule('DRAFT_ABSENCE_CONFLICT', 'Saved absences are inconsistent. Correct the draft.');
      // Saved return snapshots can remain valid even if the catalogue is later retired.
      for (const item of proposal.returns) {
        const preset = this.repository.preset(item.presetId);
        if (!preset || preset.product_name !== item.productName || preset.pack_size_ml !== item.unitVolumeMl
          || item.lineTotalMl !== item.unitVolumeMl * item.quantityCount) {
          throw rule('PACKET_REQUIREMENT_MISSING', 'Saved return snapshot is inconsistent.');
        }
      }
      if (!proposal.returnEntered && proposal.returns.length) throw rule('RETURN_NOT_ENTERED', 'Return state is inconsistent.');
      if (round.return_recheck_required) throw rule('RETURN_RECHECK_REQUIRED', 'Reconfirm actual returned milk before submitting.');
      this.writeTotals(round, proposal, true);
      return this.state(this.repository.findById(round.id), territory);
    });
  }

  // API-005: the active date-effective assignment, not a client-selected booth.
  home(query) {
    fields(query, [], ['date']);
    const date = this.readDate(query.date ?? this.today());
    if (date < daysBefore(this.today(), 92)) throw invalid('Date outside the history range.');
    const assignments = this.db.prepare(`
      SELECT territory.id AS territoryId, booth.id AS boothId, booth.name AS boothName,
        territory.name, assignment.effective_from AS assignedFrom,
        COALESCE(round.status, 'not_started') AS roundState, round.id AS roundId
      FROM territory_assignments assignment
      JOIN territories territory ON territory.id = assignment.territory_id
        AND territory.workspace_id = assignment.workspace_id AND territory.booth_id = assignment.booth_id
      JOIN booths booth ON booth.id = territory.booth_id AND booth.workspace_id = territory.workspace_id
      LEFT JOIN daily_rounds round ON round.territory_id = territory.id AND round.workspace_id = territory.workspace_id
        AND round.booth_id = territory.booth_id AND round.delivery_date = ? AND round.lineman_user_id = ?
      WHERE assignment.workspace_id = ? AND assignment.booth_id = ? AND assignment.lineman_user_id = ?
        AND assignment.effective_from <= ? AND (assignment.effective_to IS NULL OR assignment.effective_to >= ?)
        AND territory.active = 1 AND booth.active = 1
    `).all(date, this.user.id, this.scope.workspaceId, this.scope.boothId, this.user.id, date, date);
    if (assignments.length > 1) throw rule('ASSIGNMENT_OVERLAP', 'Contact the owner to resolve the assignment.');
    return assignments;
  }

  history(query) {
    fields(query, [], ['from', 'to', 'territoryId']);
    const to = this.readDate(query.to ?? this.today());
    const from = this.readDate(query.from ?? daysBefore(to, 30));
    if (from > to || from < daysBefore(to, 92) || from < daysBefore(this.today(), 92)) {
      throw invalid('History range must be within the last 93 days.');
    }
    const territoryId = query.territoryId === undefined ? null : this.territory(query.territoryId).id;
    if (territoryId !== null) {
      const assigned = this.db.prepare(`
        SELECT 1 FROM territory_assignments
        WHERE workspace_id = ? AND booth_id = ? AND territory_id = ? AND lineman_user_id = ?
          AND effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?) LIMIT 1
      `).get(this.scope.workspaceId, this.scope.boothId, territoryId, this.user.id, to, from);
      const responsible = this.db.prepare(`
        SELECT 1 FROM daily_rounds WHERE workspace_id = ? AND booth_id = ? AND territory_id = ?
          AND lineman_user_id = ? AND delivery_date BETWEEN ? AND ? LIMIT 1
      `).get(this.scope.workspaceId, this.scope.boothId, territoryId, this.user.id, from, to);
      if (!assigned && !responsible) throw forbiddenTerritory();
    }
    return this.db.prepare(`
      SELECT round.id AS roundId, round.territory_id AS territoryId, territory.name AS territoryName,
        round.delivery_date AS deliveryDate, round.status, round.total_undelivered_ml AS totalUndeliveredMl,
        round.extra_sales_ml AS extraSalesMl, round.actual_return_ml AS actualReturnMl,
        round.difference_ml AS differenceMl, round.reconciliation_status AS reconciliationStatus,
        COALESCE(actor.role = 'owner', 0) AS submittedByOwner
      FROM daily_rounds round
      JOIN territories territory ON territory.id = round.territory_id
        AND territory.workspace_id = round.workspace_id AND territory.booth_id = round.booth_id
      LEFT JOIN users actor ON actor.id = round.submitted_by_user_id AND actor.workspace_id = round.workspace_id
      WHERE round.workspace_id = ? AND round.booth_id = ? AND round.lineman_user_id = ?
        AND round.delivery_date BETWEEN ? AND ? AND (? IS NULL OR round.territory_id = ?)
      ORDER BY round.delivery_date DESC, round.id DESC
    `).all(this.scope.workspaceId, this.scope.boothId, this.user.id, from, to, territoryId, territoryId)
      .map(row => ({ ...row, submittedByOwner: Boolean(row.submittedByOwner) }));
  }
}
