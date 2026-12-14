// Round children inherit the booth from their immutable parent round.
export class RoundRepository {
  constructor(db, scope) {
    this.db = db;
    this.scope = scope;
    this.scopeArgs = [scope.workspaceId, scope.boothId];
  }

  territory(territoryId) {
    return this.db.prepare(`
      SELECT * FROM territories
      WHERE workspace_id = ? AND booth_id = ? AND id = ?
    `).get(...this.scopeArgs, territoryId);
  }

  findByDate(territoryId, date) {
    return this.db.prepare(`
      SELECT * FROM daily_rounds
      WHERE workspace_id = ? AND booth_id = ?
        AND territory_id = ? AND delivery_date = ?
    `).get(...this.scopeArgs, territoryId, date);
  }

  findById(roundId) {
    return this.db.prepare(`
      SELECT * FROM daily_rounds
      WHERE workspace_id = ? AND booth_id = ? AND id = ?
    `).get(...this.scopeArgs, roundId);
  }

  assignments(territoryId, date) {
    return this.db.prepare(`
      SELECT assignment.*, account.active AS lineman_active
      FROM territory_assignments assignment
      JOIN users account ON account.id = assignment.lineman_user_id
        AND account.workspace_id = assignment.workspace_id
        AND account.booth_id = assignment.booth_id
      WHERE assignment.workspace_id = ? AND assignment.booth_id = ?
        AND assignment.territory_id = ? AND account.role = 'lineman'
        AND assignment.effective_from <= ?
        AND (assignment.effective_to IS NULL OR assignment.effective_to >= ?)
    `).all(...this.scopeArgs, territoryId, date, date);
  }

  childArgs(round) {
    return [this.scope.workspaceId, round.id];
  }

  roster(round) {
    return this.db.prepare(`
      SELECT roster.customer_id AS customerId, customer.name,
        roster.regular_quantity_ml_snapshot AS regularQuantityMl
      FROM daily_round_customers roster
      JOIN customers customer ON customer.id = roster.customer_id
        AND customer.workspace_id = roster.workspace_id
      WHERE roster.workspace_id = ? AND roster.daily_round_id = ?
      ORDER BY customer.name COLLATE NOCASE, customer.id
    `).all(...this.childArgs(round));
  }

  regularPackets(round, customerId) {
    return this.db.prepare(`
      SELECT product_preset_id AS presetId, product_name_snapshot AS productName,
        unit_volume_ml AS unitVolumeMl, quantity_count AS quantityCount,
        unit_volume_ml * quantity_count AS lineTotalMl
      FROM daily_round_customer_packets
      WHERE workspace_id = ? AND daily_round_id = ? AND customer_id = ?
      ORDER BY product_preset_id
    `).all(...this.childArgs(round), customerId);
  }

  allRegularPackets(round) {
    const grouped = new Map();
    const rows = this.db.prepare(`
      SELECT customer_id, product_preset_id AS presetId, product_name_snapshot AS productName,
        unit_volume_ml AS unitVolumeMl, quantity_count AS quantityCount,
        unit_volume_ml * quantity_count AS lineTotalMl
      FROM daily_round_customer_packets
      WHERE workspace_id = ? AND daily_round_id = ?
      ORDER BY customer_id, product_preset_id
    `).all(...this.childArgs(round));
    for (const row of rows) {
      const { customer_id: customerId, ...packet } = row;
      if (!grouped.has(customerId)) grouped.set(customerId, []);
      grouped.get(customerId).push(packet);
    }
    return grouped;
  }

  absences(round) {
    return this.db.prepare(`
      SELECT entry.*, customer.name
      FROM daily_customer_entries entry
      JOIN customers customer ON customer.id = entry.customer_id
        AND customer.workspace_id = entry.workspace_id
      WHERE entry.workspace_id = ? AND entry.daily_round_id = ?
      ORDER BY entry.customer_id
    `).all(...this.childArgs(round));
  }

  absencePackets(round, customerId) {
    return this.db.prepare(`
      SELECT absence.product_preset_id AS presetId,
        snapshot.product_name_snapshot AS productName,
        snapshot.unit_volume_ml AS unitVolumeMl,
        absence.quantity_count AS quantityCount,
        absence.quantity_count * snapshot.unit_volume_ml AS lineTotalMl
      FROM daily_absence_packets absence
      JOIN daily_round_customer_packets snapshot
        ON snapshot.workspace_id = absence.workspace_id
        AND snapshot.daily_round_id = absence.daily_round_id
        AND snapshot.customer_id = absence.customer_id
        AND snapshot.product_preset_id = absence.product_preset_id
      WHERE absence.workspace_id = ? AND absence.daily_round_id = ?
        AND absence.customer_id = ?
      ORDER BY absence.product_preset_id
    `).all(...this.childArgs(round), customerId);
  }

  allAbsencePackets(round) {
    const grouped = new Map();
    const rows = this.db.prepare(`
      SELECT absence.customer_id,
        absence.product_preset_id AS presetId,
        snapshot.product_name_snapshot AS productName,
        snapshot.unit_volume_ml AS unitVolumeMl,
        absence.quantity_count AS quantityCount,
        absence.quantity_count * snapshot.unit_volume_ml AS lineTotalMl
      FROM daily_absence_packets absence
      JOIN daily_round_customer_packets snapshot
        ON snapshot.workspace_id = absence.workspace_id
        AND snapshot.daily_round_id = absence.daily_round_id
        AND snapshot.customer_id = absence.customer_id
        AND snapshot.product_preset_id = absence.product_preset_id
      WHERE absence.workspace_id = ? AND absence.daily_round_id = ?
      ORDER BY absence.customer_id, absence.product_preset_id
    `).all(...this.childArgs(round));
    for (const row of rows) {
      const { customer_id: customerId, ...packet } = row;
      if (!grouped.has(customerId)) grouped.set(customerId, []);
      grouped.get(customerId).push(packet);
    }
    return grouped;
  }

  extraSales(round) {
    return this.db.prepare(`
      SELECT product_preset_id AS presetId, product_name_snapshot AS productName,
        unit_volume_ml AS unitVolumeMl, quantity_count AS quantityCount,
        unit_volume_ml * quantity_count AS lineTotalMl
      FROM daily_extra_sale_items
      WHERE workspace_id = ? AND daily_round_id = ? ORDER BY product_preset_id
    `).all(...this.childArgs(round));
  }

  returns(round) {
    return this.db.prepare(`
      SELECT line_no AS lineNo, product_preset_id AS presetId,
        product_name_snapshot AS productName, unit_volume_ml AS unitVolumeMl,
        quantity_count AS quantityCount, line_total_ml AS lineTotalMl
      FROM daily_return_items
      WHERE workspace_id = ? AND daily_round_id = ? ORDER BY line_no
    `).all(...this.childArgs(round));
  }

  preset(presetId) {
    return this.db.prepare(`
      SELECT * FROM return_product_presets WHERE workspace_id = ? AND id = ?
    `).get(this.scope.workspaceId, presetId);
  }
}
