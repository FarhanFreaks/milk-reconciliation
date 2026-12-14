// All operational reads use the selected booth, never a customer's current booth.
export class OwnerReportRepository {
  constructor(db, scope) {
    this.db = db;
    this.args = [scope.workspaceId, scope.boothId];
  }

  territories(territoryId) {
    return this.db.prepare(`
      SELECT id, name, active, created_at FROM territories
      WHERE workspace_id = ? AND booth_id = ? AND (? IS NULL OR id = ?)
      ORDER BY name COLLATE NOCASE, id
    `).all(...this.args, territoryId, territoryId);
  }

  rounds(from, to, territoryId) {
    return this.db.prepare(`
      SELECT round.*, territory.name AS territory_name,
             deliveryman.display_name AS lineman_name, deliveryman.username AS lineman_username,
             actor.display_name AS submitted_by_name, actor.role AS submitted_by_role
      FROM daily_rounds round
      JOIN territories territory ON territory.workspace_id = round.workspace_id
        AND territory.booth_id = round.booth_id AND territory.id = round.territory_id
      JOIN users deliveryman ON deliveryman.workspace_id = round.workspace_id
        AND deliveryman.booth_id = round.booth_id AND deliveryman.id = round.lineman_user_id
      LEFT JOIN users actor ON actor.workspace_id = round.workspace_id AND actor.id = round.submitted_by_user_id
      WHERE round.workspace_id = ? AND round.booth_id = ?
        AND round.delivery_date BETWEEN ? AND ? AND (? IS NULL OR round.territory_id = ?)
      ORDER BY round.delivery_date DESC, territory.name COLLATE NOCASE, round.id
    `).all(...this.args, from, to, territoryId, territoryId);
  }

  assignments(from, to, territoryId) {
    return this.db.prepare(`
      SELECT assignment.territory_id, assignment.effective_from, assignment.effective_to,
             account.display_name AS lineman_name, account.username AS lineman_username, account.active AS lineman_active
      FROM territory_assignments assignment
      JOIN users account ON account.workspace_id = assignment.workspace_id
        AND account.booth_id = assignment.booth_id AND account.id = assignment.lineman_user_id
        AND account.role = 'lineman'
      WHERE assignment.workspace_id = ? AND assignment.booth_id = ?
        AND assignment.effective_from <= ? AND (assignment.effective_to IS NULL OR assignment.effective_to >= ?)
        AND (? IS NULL OR assignment.territory_id = ?)
    `).all(...this.args, to, from, territoryId, territoryId);
  }

  hasCustomer(customerId, from, to, territoryId) {
    // Authorize a historical customer filter through dated membership or a saved round.
    return Boolean(this.db.prepare(`
      SELECT 1 FROM customer_territory_history history
      JOIN territories territory ON territory.workspace_id = history.workspace_id AND territory.id = history.territory_id
      WHERE history.workspace_id = ? AND territory.booth_id = ? AND history.customer_id = ?
        AND history.effective_from <= ? AND (history.effective_to IS NULL OR history.effective_to >= ?)
        AND (? IS NULL OR territory.id = ?)
      UNION ALL
      SELECT 1 FROM daily_customer_entries entry
      JOIN daily_rounds round ON round.workspace_id = entry.workspace_id AND round.id = entry.daily_round_id
      WHERE round.workspace_id = ? AND round.booth_id = ? AND entry.customer_id = ?
        AND round.delivery_date BETWEEN ? AND ? AND (? IS NULL OR round.territory_id = ?)
      LIMIT 1
    `).get(...this.args, customerId, to, from, territoryId, territoryId,
      ...this.args, customerId, from, to, territoryId, territoryId));
  }

  hasInconsistentAbsenceTotals(from, to, territoryId) {
    return Boolean(this.db.prepare(`
      SELECT 1 FROM daily_rounds round
      WHERE round.workspace_id = ? AND round.booth_id = ? AND round.status = 'submitted'
        AND round.delivery_date BETWEEN ? AND ? AND (? IS NULL OR round.territory_id = ?)
        AND round.total_undelivered_ml IS NOT (
          -- Round IDs are globally unique. Seek by round, then filter by tenant.
          -- A workspace predicate in WHERE can scan the tenant once per round.
          SELECT COALESCE(SUM(entry.undelivered_ml)
            FILTER (WHERE entry.workspace_id = round.workspace_id), 0)
          FROM daily_customer_entries entry
          WHERE entry.daily_round_id = round.id
        ) LIMIT 1
    `).get(...this.args, from, to, territoryId, territoryId));
  }

  absences(from, to, territoryId, customerId) {
    return this.db.prepare(`
      SELECT entry.customer_id AS customerId, customer.name AS customerName,
             territory.name AS territoryName, round.delivery_date AS date,
             entry.absence_type AS type, entry.undelivered_ml AS undeliveredMl,
             entry.regular_quantity_ml_snapshot AS regularQuantityMl
      FROM daily_customer_entries entry
      JOIN daily_rounds round ON round.workspace_id = entry.workspace_id AND round.id = entry.daily_round_id
      JOIN customers customer ON customer.workspace_id = entry.workspace_id AND customer.id = entry.customer_id
      JOIN territories territory ON territory.workspace_id = round.workspace_id
        AND territory.booth_id = round.booth_id AND territory.id = round.territory_id
      WHERE round.workspace_id = ? AND round.booth_id = ? AND round.status = 'submitted'
        AND round.delivery_date BETWEEN ? AND ? AND (? IS NULL OR round.territory_id = ?)
        AND (? IS NULL OR entry.customer_id = ?)
      ORDER BY customer.name COLLATE NOCASE, customer.id, round.delivery_date, round.id
    `).all(...this.args, from, to, territoryId, territoryId, customerId, customerId);
  }
}
