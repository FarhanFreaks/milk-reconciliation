import { rule } from '../utils/masterValidation.js';
import { AppError } from '../utils/errors.js';
import { CustomerRepository } from '../repositories/customerRepository.js';

function absenceConflict(roundId, customerId) {
  return new AppError('BUSINESS_RULE_VIOLATION', 422,
    'The change conflicts with a saved draft absence. Correct the draft first or choose a later date.',
    { rule: 'DRAFT_ABSENCE_CONFLICT', roundId, customerId });
}

function loadRequirements(db, round) {
  const repository = new CustomerRepository(db, round.workspace_id);
  const eligible = repository.eligibleCustomers(round.territory_id, round.delivery_date);
  const historyIds = eligible.map(customer => customer.quantity_history_id).filter(Boolean);
  const packetsByHistory = repository.packetsByHistory(historyIds);
  const requirements = new Map();
  for (const customer of eligible) {
    const packets = customer.quantity_history_id ? (packetsByHistory.get(customer.quantity_history_id) ?? []) : [];
    if (!customer.quantity_history_id || customer.composition_mode !== 'packets' || !packets.length ||
        packets.reduce((sum, packet) => sum + packet.lineTotalMl, 0) !== customer.quantity_ml) {
      throw rule('PACKET_REQUIREMENT_MISSING', 'An eligible customer has no verified packet requirement.');
    }
    requirements.set(customer.id, { history: { id: customer.quantity_history_id, quantity_ml: customer.quantity_ml }, packets });
  }

  return requirements;
}

function loadAbsencePacketsMap(db, roundArgs) {
  const grouped = new Map();
  const rows = db.prepare(`
    SELECT * FROM daily_absence_packets WHERE workspace_id = ? AND daily_round_id = ?
  `).all(...roundArgs);
  for (const row of rows) {
    if (!grouped.has(row.customer_id)) grouped.set(row.customer_id, []);
    grouped.get(row.customer_id).push(row);
  }
  return grouped;
}

function validateSavedAbsences(db, round, roundArgs, requirements, absencePacketsMap) {
  const absences = db.prepare(`
    SELECT * FROM daily_customer_entries WHERE workspace_id = ? AND daily_round_id = ?
  `).all(...roundArgs);
  // Validate existing choices against the proposed new roster before any snapshot writes.
  for (const absence of absences) {
    const requirement = requirements.get(absence.customer_id);
    const selected = absencePacketsMap.get(absence.customer_id) ?? [];
    if (!requirement || !selected.length) throw absenceConflict(round.id, absence.customer_id);
    for (const packet of selected) {
      const allowed = requirement.packets.find(item => item.presetId === packet.product_preset_id);
      if (!allowed || packet.quantity_count > allowed.quantityCount) {
        throw absenceConflict(round.id, absence.customer_id);
      }
    }
  }

  return absences;
}

function syncRoster(db, roundArgs, requirements) {
  const existing = db.prepare(`
    SELECT * FROM daily_round_customers WHERE workspace_id = ? AND daily_round_id = ?
  `).all(...roundArgs);
  for (const customer of existing) {
    if (requirements.has(customer.customer_id)) continue;
    db.prepare(`DELETE FROM daily_round_customer_packets
      WHERE workspace_id = ? AND daily_round_id = ? AND customer_id = ?`).run(...roundArgs, customer.customer_id);
    db.prepare(`DELETE FROM daily_round_customers
      WHERE workspace_id = ? AND daily_round_id = ? AND customer_id = ?`).run(...roundArgs, customer.customer_id);
  }

  let allocatedMl = 0;
  for (const [customerId, { history, packets }] of requirements) {
    allocatedMl += history.quantity_ml;
    db.prepare(`
      INSERT INTO daily_round_customers (workspace_id, daily_round_id, customer_id, quantity_history_id, regular_quantity_ml_snapshot)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(daily_round_id, customer_id) DO UPDATE SET
        quantity_history_id = excluded.quantity_history_id,
        regular_quantity_ml_snapshot = excluded.regular_quantity_ml_snapshot
    `).run(...roundArgs, customerId, history.id, history.quantity_ml);
    const oldPackets = db.prepare(`SELECT product_preset_id FROM daily_round_customer_packets
      WHERE workspace_id = ? AND daily_round_id = ? AND customer_id = ?`).all(...roundArgs, customerId);
    for (const old of oldPackets) {
      if (packets.some(packet => packet.presetId === old.product_preset_id)) continue;
      db.prepare(`DELETE FROM daily_round_customer_packets WHERE workspace_id = ? AND daily_round_id = ?
        AND customer_id = ? AND product_preset_id = ?`).run(...roundArgs, customerId, old.product_preset_id);
    }
    for (const packet of packets) {
      db.prepare(`
        INSERT INTO daily_round_customer_packets (workspace_id, daily_round_id, customer_id,
          product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(daily_round_id, customer_id, product_preset_id) DO UPDATE SET
          product_name_snapshot = excluded.product_name_snapshot,
          unit_volume_ml = excluded.unit_volume_ml, quantity_count = excluded.quantity_count
      `).run(...roundArgs, customerId, packet.presetId, packet.productName, packet.unitVolumeMl, packet.quantityCount);
    }
  }

  return allocatedMl;
}

function refreshAbsenceTotals(db, roundArgs, requirements, absences, timestamp) {
  const [workspaceId] = roundArgs;
  // Keep every saved absence selection. Recompute its derived regular volume and full/partial status.
  let undeliveredMl = 0;
  for (const absence of absences) {
    const regularMl = requirements.get(absence.customer_id).history.quantity_ml;
    const { total } = db.prepare(`
      SELECT SUM(a.quantity_count * p.unit_volume_ml) AS total
      FROM daily_absence_packets a JOIN daily_round_customer_packets p
        ON p.daily_round_id = a.daily_round_id AND p.customer_id = a.customer_id
        AND p.product_preset_id = a.product_preset_id AND p.workspace_id = a.workspace_id
      WHERE a.workspace_id = ? AND a.daily_round_id = ? AND a.customer_id = ?
    `).get(...roundArgs, absence.customer_id);
    undeliveredMl += total;
    db.prepare(`UPDATE daily_customer_entries SET regular_quantity_ml_snapshot = ?, undelivered_ml = ?,
      absence_type = ?, updated_at = ? WHERE workspace_id = ? AND id = ?`)
      .run(regularMl, total, total === regularMl ? 'full' : 'partial', timestamp, workspaceId, absence.id);
  }

  return undeliveredMl;
}

function updateRoundTotals(db, round, roundArgs, allocatedMl, undeliveredMl, timestamp) {
  const [workspaceId] = roundArgs;
  const extra = db.prepare(`
    SELECT COALESCE(SUM(e.unit_volume_ml * e.quantity_count), 0) AS total,
      COALESCE(MAX(e.quantity_count > COALESCE((SELECT SUM(a.quantity_count) FROM daily_absence_packets a
        WHERE a.workspace_id = e.workspace_id AND a.daily_round_id = e.daily_round_id
          AND a.product_preset_id = e.product_preset_id), 0)), 0) AS invalid
    FROM daily_extra_sale_items e WHERE e.workspace_id = ? AND e.daily_round_id = ?
  `).get(...roundArgs);
  // Existing invalid sale selections stay visible and block submission; never clamp them.
  const expected = extra.invalid || extra.total > undeliveredMl ? null : undeliveredMl - extra.total;
  const difference = expected === null || round.actual_return_ml === null ? null : round.actual_return_ml - expected;
  const status = difference === null ? 'pending' : difference === 0 ? 'matched' : 'mismatch';
  const expectedChanged = round.return_entered === 1 && (expected !== round.expected_return_ml || undeliveredMl !== round.total_undelivered_ml);
  const recheck = round.return_entered === 1 && (Boolean(round.return_recheck_required) || expectedChanged) ? 1 : 0;
  db.prepare(`UPDATE daily_rounds SET allocated_ml = ?, total_undelivered_ml = ?, extra_sales_ml = ?,
    expected_return_ml = ?, difference_ml = ?, reconciliation_status = ?, return_recheck_required = ?, row_version = row_version + 1,
    updated_at = ? WHERE workspace_id = ? AND booth_id = ? AND id = ? AND status = 'draft'`)
    .run(allocatedMl, undeliveredMl, extra.total, expected, difference, status, recheck, timestamp, workspaceId, round.booth_id, round.id);
}

// Rebuild eligible roster from dated history. Never change submitted/reopened rounds.
export function refreshDraftRoster(db, round, today, timestamp) {
  if (!db.inTransaction) throw new Error('Draft refresh requires an active transaction.');
  if (round.status !== 'draft') throw new Error('Only draft rounds may be refreshed.');
  const workspaceId = round.workspace_id;
  if (round.delivery_date < today) {
    throw new AppError('DATE_NOT_ALLOWED', 409, 'The change would affect an overdue draft. Choose a later date.');
  }
  if (round.quantity_mode !== 'packets') {
    throw rule('PACKET_REQUIREMENT_MISSING', 'Legacy drafts must be verified before editing.');
  }
  const roundArgs = [workspaceId, round.id];
  const requirements = loadRequirements(db, round);
  const absencePacketsMap = loadAbsencePacketsMap(db, roundArgs);
  const absences = validateSavedAbsences(db, round, roundArgs, requirements, absencePacketsMap);
  const allocatedMl = syncRoster(db, roundArgs, requirements);
  const undeliveredMl = refreshAbsenceTotals(db, roundArgs, requirements, absences, timestamp);
  updateRoundTotals(db, round, roundArgs, allocatedMl, undeliveredMl, timestamp);
}
