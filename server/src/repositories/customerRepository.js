// All customer identities are workspace-owned. Membership determines the booth on a date.
export class CustomerRepository {
  constructor(db, workspaceId) {
    this.db = db;
    this.workspaceId = workspaceId;
  }

  membership(customerId, date) {
    return this.db.prepare(`
      SELECT h.*, t.name AS territory_name, t.booth_id
      FROM customer_territory_history h
      JOIN territories t ON t.id = h.territory_id AND t.workspace_id = h.workspace_id
      WHERE h.workspace_id = ? AND h.customer_id = ?
        AND h.effective_from <= ? AND (h.effective_to IS NULL OR h.effective_to >= ?)
    `).get(this.workspaceId, customerId, date, date);
  }

  customer(customerId) {
    return this.db.prepare(`
      SELECT * FROM customers WHERE workspace_id = ? AND id = ?
    `).get(this.workspaceId, customerId);
  }

  territory(territoryId) {
    return this.db.prepare(`
      SELECT t.*, b.active AS booth_active FROM territories t
      JOIN booths b ON b.id = t.booth_id AND b.workspace_id = t.workspace_id
      WHERE t.workspace_id = ? AND t.id = ?
    `).get(this.workspaceId, territoryId);
  }

  periods(customerId) {
    return this.db.prepare(`
      SELECT * FROM customer_active_periods WHERE workspace_id = ? AND customer_id = ?
      ORDER BY active_from, id
    `).all(this.workspaceId, customerId);
  }

  quantities(customerId) {
    return this.db.prepare(`
      SELECT * FROM customer_quantity_history WHERE workspace_id = ? AND customer_id = ?
      ORDER BY effective_from, id
    `).all(this.workspaceId, customerId);
  }

  quantityAt(customerId, date) {
    return this.db.prepare(`
      SELECT * FROM customer_quantity_history WHERE workspace_id = ? AND customer_id = ?
        AND effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?)
    `).get(this.workspaceId, customerId, date, date);
  }

  packets(historyId) {
    return this.db.prepare(`
      SELECT product_preset_id AS presetId, product_name_snapshot AS productName,
        unit_volume_ml AS unitVolumeMl, quantity_count AS quantityCount,
        unit_volume_ml * quantity_count AS lineTotalMl
      FROM customer_quantity_packets WHERE workspace_id = ? AND quantity_history_id = ?
      ORDER BY product_preset_id
    `).all(this.workspaceId, historyId);
  }

  packetsByHistory(historyIds) {
    const grouped = new Map();
    if (!historyIds.length) return grouped;
    const placeholders = historyIds.map(() => '?').join(',');
    const rows = this.db.prepare(`
      SELECT quantity_history_id, product_preset_id AS presetId, product_name_snapshot AS productName,
        unit_volume_ml AS unitVolumeMl, quantity_count AS quantityCount,
        unit_volume_ml * quantity_count AS lineTotalMl
      FROM customer_quantity_packets
      WHERE workspace_id = ? AND quantity_history_id IN (${placeholders})
      ORDER BY quantity_history_id, product_preset_id
    `).all(this.workspaceId, ...historyIds);
    for (const row of rows) {
      const { quantity_history_id: id, ...packet } = row;
      if (!grouped.has(id)) grouped.set(id, []);
      grouped.get(id).push(packet);
    }
    return grouped;
  }

  directory(boothId, date) {
    return this.db.prepare(`
      SELECT c.*, h.territory_id AS applicable_territory_id, t.name AS territory_name,
        q.id AS quantity_history_id, q.quantity_ml, q.composition_mode,
        EXISTS (SELECT 1 FROM customer_active_periods s
          WHERE s.workspace_id = c.workspace_id AND s.customer_id = c.id
            AND s.active_from <= @date AND (s.active_until IS NULL OR s.active_until >= @date)
        ) AS in_service
      FROM customers c
      JOIN customer_territory_history h ON h.workspace_id = c.workspace_id AND h.customer_id = c.id
      JOIN territories t ON t.workspace_id = h.workspace_id AND t.id = h.territory_id
      LEFT JOIN customer_quantity_history q ON q.workspace_id = c.workspace_id AND q.customer_id = c.id
        AND q.effective_from <= @date AND (q.effective_to IS NULL OR q.effective_to >= @date)
      WHERE c.workspace_id = @workspaceId AND t.booth_id = @boothId
        AND h.effective_from <= @date AND (h.effective_to IS NULL OR h.effective_to >= @date)
      ORDER BY c.name COLLATE NOCASE, c.id
    `).all({ workspaceId: this.workspaceId, boothId, date });
  }

  // Restrict both the membership interval and the round's actual immutable scope.
  affectedRounds(customerId, fromDate, territoryIds = []) {
    const rounds = this.db.prepare(`
      SELECT r.* FROM daily_rounds r
      WHERE r.workspace_id = ? AND r.delivery_date >= ?
        AND EXISTS (SELECT 1 FROM customer_territory_history h
          WHERE h.workspace_id = r.workspace_id AND h.customer_id = ?
            AND h.territory_id = r.territory_id AND h.effective_from <= r.delivery_date
            AND (h.effective_to IS NULL OR h.effective_to >= r.delivery_date))
      ORDER BY r.delivery_date, r.id
    `).all(this.workspaceId, fromDate, customerId);
    const additional = this.db.prepare(`
      SELECT * FROM daily_rounds WHERE workspace_id = ? AND territory_id = ? AND delivery_date >= ?
    `);
    for (const territoryId of territoryIds) {
      rounds.push(...additional.all(this.workspaceId, territoryId, fromDate));
    }
    return [...new Map(rounds.map(round => [round.id, round])).values()];
  }

  // Called for an authorized round inside the administrative transaction.
  eligibleCustomers(territoryId, date) {
    return this.db.prepare(`
      SELECT c.id, c.name, q.id AS quantity_history_id, q.quantity_ml, q.composition_mode
      FROM customers c
      JOIN customer_territory_history h ON h.workspace_id = c.workspace_id AND h.customer_id = c.id
      LEFT JOIN customer_quantity_history q ON q.workspace_id = c.workspace_id AND q.customer_id = c.id
        AND q.effective_from <= @date AND (q.effective_to IS NULL OR q.effective_to >= @date)
      WHERE c.workspace_id = @workspaceId AND h.territory_id = @territoryId
        AND h.effective_from <= @date AND (h.effective_to IS NULL OR h.effective_to >= @date)
        AND EXISTS (SELECT 1 FROM customer_active_periods s
          WHERE s.workspace_id = c.workspace_id AND s.customer_id = c.id
            AND s.active_from <= @date AND (s.active_until IS NULL OR s.active_until >= @date))
      ORDER BY c.id
    `).all({ workspaceId: this.workspaceId, territoryId, date });
  }
}
