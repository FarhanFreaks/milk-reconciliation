// DairyTrack STEP-009B — read-only integrity checks (§8.5, §26).
import { config } from '../config/index.js';

// Inclusive effective-date ranges. NULL end means still open.
const covers = (alias, date, start = 'effective_from', end = 'effective_to') =>
  `${alias}.${start} <= ${date} AND (${alias}.${end} IS NULL OR ${alias}.${end} >= ${date})`;
const overlaps = (a, b, start = 'effective_from', end = 'effective_to') =>
  `(${a}.${end} IS NULL OR ${b}.${start} <= ${a}.${end}) AND (${b}.${end} IS NULL OR ${a}.${start} <= ${b}.${end})`;
const eligible = (customer, round, scoped = false) => `EXISTS (
    SELECT 1 FROM customer_territory_history h
    WHERE ${scoped ? 'h.workspace_id = @workspaceId AND ' : ''}h.customer_id = ${customer} AND h.territory_id = ${round}.territory_id
      AND ${covers('h', `${round}.delivery_date`)}
  ) AND EXISTS (
    SELECT 1 FROM customer_active_periods s
    WHERE ${scoped ? 's.workspace_id = @workspaceId AND ' : ''}s.customer_id = ${customer}
      AND ${covers('s', `${round}.delivery_date`, 'active_from', 'active_until')}
  )`;

// Each query returns only violating records, not the valid records.
const checks = [
  ['IC-01', 'Round totals', `
    SELECT r.id FROM daily_rounds r WHERE r.total_undelivered_ml IS NOT (
      SELECT COALESCE(SUM(e.undelivered_ml), 0) FROM daily_customer_entries e WHERE e.daily_round_id=r.id
    )`],
  ['IC-02', 'Return totals', `
    SELECT r.id FROM daily_rounds r WHERE
    (r.return_entered=1 AND r.actual_return_ml IS NOT (
      SELECT COALESCE(SUM(i.line_total_ml), 0) FROM daily_return_items i WHERE i.daily_round_id=r.id
    )) OR (r.return_entered=0 AND (r.actual_return_ml IS NOT NULL OR EXISTS (
      SELECT 1 FROM daily_return_items i WHERE i.daily_round_id=r.id
    )))`],
  ['IC-03', 'Expected return', `
    SELECT id FROM daily_rounds WHERE
      (expected_return_ml IS NOT NULL AND expected_return_ml != total_undelivered_ml-extra_sales_ml)
      OR (status IN ('submitted','reopened') AND extra_sales_ml > total_undelivered_ml)`],
  ['IC-04', 'Difference and status', `
    SELECT id FROM daily_rounds WHERE difference_ml IS NOT (actual_return_ml-expected_return_ml)
      OR reconciliation_status != CASE WHEN actual_return_ml IS NULL OR expected_return_ml IS NULL THEN 'pending'
        WHEN actual_return_ml=expected_return_ml THEN 'matched' ELSE 'mismatch' END`],
  ['IC-05', 'Submitted completeness', `
    SELECT id FROM daily_rounds WHERE status='submitted'
      AND (return_entered=0 OR expected_return_ml IS NULL OR actual_return_ml IS NULL)`],
  ['IC-06', 'Entry membership', `
    SELECT e.id FROM daily_customer_entries e JOIN daily_rounds r ON r.id=e.daily_round_id
      WHERE NOT (${eligible('e.customer_id','r')})`],
  ['IC-07', 'Entry bounds', `
    SELECT id FROM daily_customer_entries WHERE NOT (
      (absence_type='full' AND undelivered_ml=regular_quantity_ml_snapshot AND undelivered_ml>0)
      OR (absence_type='partial' AND undelivered_ml>0 AND undelivered_ml<regular_quantity_ml_snapshot))`],
  ['IC-08', 'Assignment overlap', `
    SELECT 'assignment overlap' AS issue, a.id, b.id AS other_id FROM territory_assignments a
      JOIN territory_assignments b ON a.id<b.id AND (a.territory_id=b.territory_id OR a.lineman_user_id=b.lineman_user_id)
      WHERE ${overlaps('a','b')}
    UNION ALL
    SELECT 'round assignment',r.id,NULL FROM daily_rounds r WHERE NOT EXISTS (
      SELECT 1 FROM territory_assignments a WHERE a.territory_id=r.territory_id
        AND a.lineman_user_id=r.lineman_user_id AND ${covers('a','r.delivery_date')})`],
  ['IC-09', 'Quantity overlap', `
    SELECT a.id,b.id AS other_id FROM customer_quantity_history a JOIN customer_quantity_history b
      ON a.id<b.id AND a.customer_id=b.customer_id WHERE ${overlaps('a','b')}`],
  ['IC-10', 'Return line totals', `SELECT id FROM daily_return_items WHERE line_total_ml IS NOT unit_volume_ml*quantity_count`],
  ['IC-12', 'Territory history', `
    SELECT 'overlap' AS issue,a.id,b.id AS other_id FROM customer_territory_history a
      JOIN customer_territory_history b ON a.id<b.id AND a.customer_id=b.customer_id WHERE ${overlaps('a','b')}
    UNION ALL
    SELECT 'customer history',c.id,NULL FROM customers c WHERE
      (SELECT COUNT(*) FROM customer_territory_history h WHERE h.customer_id=c.id AND h.effective_to IS NULL) != 1
      OR c.territory_id IS NOT (SELECT h.territory_id FROM customer_territory_history h WHERE h.customer_id=c.id ORDER BY h.effective_from DESC,h.id DESC LIMIT 1)
      OR c.active_from IS NOT (SELECT MIN(h.effective_from) FROM customer_territory_history h WHERE h.customer_id=c.id)`],
  ['IC-13', 'Service periods', `
    SELECT 'overlap' AS issue,a.id,b.id AS other_id FROM customer_active_periods a
      JOIN customer_active_periods b ON a.id<b.id AND a.customer_id=b.customer_id
      WHERE ${overlaps('a','b','active_from','active_until')}
    UNION ALL
    SELECT 'customer service',c.id,NULL FROM customers c WHERE
      (SELECT COUNT(*) FROM customer_active_periods s WHERE s.customer_id=c.id AND s.active_until IS NULL) != c.active
      OR c.active_from IS NOT (SELECT MIN(s.active_from) FROM customer_active_periods s WHERE s.customer_id=c.id)
      OR c.active_until IS NOT (SELECT s.active_until FROM customer_active_periods s WHERE s.customer_id=c.id ORDER BY s.active_from DESC,s.id DESC LIMIT 1)`],
  ['IC-14', 'Return line presets', `SELECT i.id FROM daily_return_items i LEFT JOIN return_product_presets p ON p.id=i.product_preset_id WHERE p.id IS NULL`],
  ['IC-15', 'Requirement composition', `
    SELECT h.id FROM customer_quantity_history h WHERE
      (h.composition_mode='packets' AND (
        h.quantity_ml IS NOT (SELECT SUM(p.unit_volume_ml*p.quantity_count) FROM customer_quantity_packets p WHERE p.quantity_history_id=h.id)
        OR EXISTS (SELECT 1 FROM customer_quantity_packets p WHERE p.quantity_history_id=h.id AND
          (typeof(p.quantity_count)!='integer' OR p.quantity_count NOT BETWEEN 1 AND 1000 OR typeof(p.unit_volume_ml)!='integer' OR p.unit_volume_ml NOT BETWEEN 1 AND 20000))
        OR EXISTS (SELECT 1 FROM customer_quantity_packets p WHERE p.quantity_history_id=h.id GROUP BY p.product_preset_id HAVING COUNT(*)>1)))
      OR (h.composition_mode='legacy' AND EXISTS (SELECT 1 FROM customer_quantity_packets p WHERE p.quantity_history_id=h.id))`],
  ['IC-16', 'Full roster snapshot', `
    SELECT 'allocation' AS issue,r.id AS round_id,NULL AS customer_id FROM daily_rounds r WHERE r.quantity_mode='packets'
      AND r.allocated_ml IS NOT (SELECT COALESCE(SUM(c.regular_quantity_ml_snapshot),0) FROM daily_round_customers c WHERE c.daily_round_id=r.id)
    UNION ALL
    SELECT 'missing eligible customer',r.id,c.id FROM daily_rounds r CROSS JOIN customers c WHERE r.quantity_mode='packets'
      AND ${eligible('c.id','r')} AND NOT EXISTS (SELECT 1 FROM daily_round_customers s WHERE s.daily_round_id=r.id AND s.customer_id=c.id)
    UNION ALL
    SELECT 'roster or requirement',r.id,s.customer_id FROM daily_round_customers s JOIN daily_rounds r ON r.id=s.daily_round_id
      LEFT JOIN customer_quantity_history h ON h.id=s.quantity_history_id WHERE r.quantity_mode='packets' AND (
        NOT (${eligible('s.customer_id','r')}) OR h.id IS NULL OR h.customer_id!=s.customer_id OR h.composition_mode!='packets'
        OR NOT (${covers('h','r.delivery_date')}) OR s.regular_quantity_ml_snapshot IS NOT h.quantity_ml
        OR s.regular_quantity_ml_snapshot IS NOT (SELECT SUM(p.unit_volume_ml*p.quantity_count) FROM daily_round_customer_packets p WHERE p.daily_round_id=r.id AND p.customer_id=s.customer_id)
        OR EXISTS (SELECT product_preset_id,product_name_snapshot,unit_volume_ml,quantity_count FROM customer_quantity_packets WHERE quantity_history_id=s.quantity_history_id
          EXCEPT SELECT product_preset_id,product_name_snapshot,unit_volume_ml,quantity_count FROM daily_round_customer_packets WHERE daily_round_id=r.id AND customer_id=s.customer_id)
        OR EXISTS (SELECT product_preset_id,product_name_snapshot,unit_volume_ml,quantity_count FROM daily_round_customer_packets WHERE daily_round_id=r.id AND customer_id=s.customer_id
          EXCEPT SELECT product_preset_id,product_name_snapshot,unit_volume_ml,quantity_count FROM customer_quantity_packets WHERE quantity_history_id=s.quantity_history_id))`],
  ['IC-17', 'Customer packet bounds', `
    SELECT 'absence parent' AS issue,e.id FROM daily_customer_entries e JOIN daily_rounds r ON r.id=e.daily_round_id
      LEFT JOIN daily_round_customers c ON c.daily_round_id=e.daily_round_id AND c.customer_id=e.customer_id
      WHERE r.quantity_mode='packets' AND (c.id IS NULL OR e.regular_quantity_ml_snapshot IS NOT c.regular_quantity_ml_snapshot
      OR e.undelivered_ml IS NOT (SELECT SUM(a.quantity_count*p.unit_volume_ml) FROM daily_absence_packets a
        JOIN daily_round_customer_packets p ON p.daily_round_id=a.daily_round_id AND p.customer_id=a.customer_id AND p.product_preset_id=a.product_preset_id
        WHERE a.daily_round_id=e.daily_round_id AND a.customer_id=e.customer_id)
      OR e.absence_type IS NOT CASE WHEN e.undelivered_ml=e.regular_quantity_ml_snapshot THEN 'full' ELSE 'partial' END
      OR e.undelivered_ml<=0 OR e.undelivered_ml>e.regular_quantity_ml_snapshot)
    UNION ALL
    SELECT 'absence packet',a.id FROM daily_absence_packets a JOIN daily_rounds r ON r.id=a.daily_round_id
      LEFT JOIN daily_round_customer_packets p ON p.daily_round_id=a.daily_round_id AND p.customer_id=a.customer_id AND p.product_preset_id=a.product_preset_id
      LEFT JOIN daily_customer_entries e ON e.daily_round_id=a.daily_round_id AND e.customer_id=a.customer_id
      WHERE r.quantity_mode='packets' AND (p.id IS NULL OR e.id IS NULL OR a.quantity_count>p.quantity_count OR typeof(a.quantity_count)!='integer' OR a.quantity_count<1)`],
  ['IC-18', 'Extra-sale packet pool', `
    WITH pool AS (SELECT daily_round_id,product_preset_id,SUM(quantity_count) AS available FROM daily_absence_packets GROUP BY daily_round_id,product_preset_id),
    invalid AS (SELECT e.daily_round_id FROM daily_extra_sale_items e LEFT JOIN pool p ON p.daily_round_id=e.daily_round_id AND p.product_preset_id=e.product_preset_id
      WHERE e.quantity_count>COALESCE(p.available,0) OR typeof(e.quantity_count)!='integer' OR e.quantity_count<1)
    SELECT r.id FROM daily_rounds r WHERE r.quantity_mode='packets' AND (
      r.extra_sales_ml IS NOT (SELECT COALESCE(SUM(e.quantity_count*e.unit_volume_ml),0) FROM daily_extra_sale_items e WHERE e.daily_round_id=r.id)
      OR ((r.extra_sales_ml>r.total_undelivered_ml OR EXISTS (SELECT 1 FROM invalid i WHERE i.daily_round_id=r.id))
        AND (r.status!='draft' OR r.expected_return_ml IS NOT NULL OR r.difference_ml IS NOT NULL OR r.reconciliation_status!='pending')))`],
  ['IC-19', 'Catalogue identity and legacy', `
    WITH snapshots AS (
      SELECT 'requirement' AS source,id,product_preset_id,product_name_snapshot,unit_volume_ml FROM customer_quantity_packets
      UNION ALL SELECT 'roster',id,product_preset_id,product_name_snapshot,unit_volume_ml FROM daily_round_customer_packets
      UNION ALL SELECT 'extra sale',id,product_preset_id,product_name_snapshot,unit_volume_ml FROM daily_extra_sale_items
      UNION ALL SELECT 'return',id,product_preset_id,product_name_snapshot,unit_volume_ml FROM daily_return_items)
    SELECT s.source AS issue,s.id FROM snapshots s LEFT JOIN return_product_presets p ON p.id=s.product_preset_id
      WHERE p.id IS NULL OR s.product_name_snapshot COLLATE BINARY IS NOT p.product_name COLLATE BINARY OR s.unit_volume_ml IS NOT p.pack_size_ml
    UNION ALL
    SELECT 'unavailable required preset',p.id FROM return_product_presets p WHERE (p.active=0 OR p.retired_at IS NOT NULL)
      AND EXISTS (SELECT 1 FROM customer_quantity_packets q JOIN customer_quantity_history h ON h.id=q.quantity_history_id
        WHERE q.product_preset_id=p.id AND (h.effective_to IS NULL OR h.effective_to>=@today))
    UNION ALL
    SELECT 'retired active preset',id FROM return_product_presets WHERE retired_at IS NOT NULL AND active=1
    UNION ALL
    SELECT 'incomplete packet roster',r.id FROM daily_rounds r WHERE r.quantity_mode='packets' AND (
      r.allocated_ml IS NOT (SELECT COALESCE(SUM(c.regular_quantity_ml_snapshot),0) FROM daily_round_customers c WHERE c.daily_round_id=r.id)
      OR EXISTS (SELECT 1 FROM daily_round_customers c WHERE c.daily_round_id=r.id AND c.regular_quantity_ml_snapshot IS NOT (
        SELECT SUM(p.unit_volume_ml*p.quantity_count) FROM daily_round_customer_packets p WHERE p.daily_round_id=r.id AND p.customer_id=c.customer_id)))
    UNION ALL
    SELECT 'legacy packet children',r.id FROM daily_rounds r WHERE r.quantity_mode='legacy' AND (
      EXISTS (SELECT 1 FROM daily_round_customer_packets p WHERE p.daily_round_id=r.id)
      OR EXISTS (SELECT 1 FROM daily_absence_packets p WHERE p.daily_round_id=r.id)
      OR EXISTS (SELECT 1 FROM daily_extra_sale_items p WHERE p.daily_round_id=r.id))`],
];

// Tenant checks are applied only after the version-003 tables exist.
const tenantChecks = [
  ["IC-20", "User and booth ownership", "SELECT 'workspace owner' AS issue,w.id FROM workspaces w WHERE (SELECT COUNT(*) FROM users u WHERE u.workspace_id=w.id AND u.role='owner')<>1\nUNION ALL SELECT 'user scope',u.id FROM users u LEFT JOIN workspaces w ON w.id=u.workspace_id LEFT JOIN booths b ON b.id=u.booth_id AND b.workspace_id=u.workspace_id WHERE w.id IS NULL OR (u.role='owner' AND u.booth_id IS NOT NULL) OR (u.role='lineman' AND b.id IS NULL)\nUNION ALL SELECT 'booth scope',b.id FROM booths b LEFT JOIN workspaces w ON w.id=b.workspace_id WHERE w.id IS NULL"],
  ["IC-21", "Territory and assignment scope", "SELECT 'territory' AS issue,t.id FROM territories t LEFT JOIN booths b ON b.id=t.booth_id AND b.workspace_id=t.workspace_id WHERE b.id IS NULL\nUNION ALL SELECT 'assignment',a.id FROM territory_assignments a LEFT JOIN territories t ON t.id=a.territory_id AND t.workspace_id=a.workspace_id AND t.booth_id=a.booth_id LEFT JOIN users u ON u.id=a.lineman_user_id AND u.workspace_id=a.workspace_id AND u.booth_id=a.booth_id AND u.role='lineman' WHERE t.id IS NULL OR u.id IS NULL"],
  ["IC-22", "Customer membership scope", "SELECT 'customer territory' AS issue,c.id FROM customers c LEFT JOIN territories t ON t.id=c.territory_id AND t.workspace_id=c.workspace_id WHERE t.id IS NULL\nUNION ALL SELECT 'membership',h.id FROM customer_territory_history h LEFT JOIN customers c ON c.id=h.customer_id AND c.workspace_id=h.workspace_id LEFT JOIN territories t ON t.id=h.territory_id AND t.workspace_id=h.workspace_id WHERE c.id IS NULL OR t.id IS NULL\nUNION ALL SELECT 'service period',h.id FROM customer_active_periods h LEFT JOIN customers c ON c.id=h.customer_id AND c.workspace_id=h.workspace_id WHERE c.id IS NULL\nUNION ALL SELECT 'requirement',h.id FROM customer_quantity_history h LEFT JOIN customers c ON c.id=h.customer_id AND c.workspace_id=h.workspace_id WHERE c.id IS NULL"],
  ["IC-23", "Historical round ownership and actors", "SELECT 'round' AS issue,r.id FROM daily_rounds r LEFT JOIN territories t ON t.id=r.territory_id AND t.workspace_id=r.workspace_id AND t.booth_id=r.booth_id LEFT JOIN users u ON u.id=r.lineman_user_id AND u.workspace_id=r.workspace_id AND u.booth_id=r.booth_id AND u.role='lineman' WHERE t.id IS NULL OR u.id IS NULL\nUNION ALL SELECT 'creator',r.id FROM daily_rounds r LEFT JOIN users u ON u.id=r.created_by_user_id AND u.workspace_id=r.workspace_id AND (u.role='owner' OR (u.role='lineman' AND u.booth_id=r.booth_id AND u.id=r.lineman_user_id)) WHERE u.id IS NULL\nUNION ALL SELECT 'submitter',r.id FROM daily_rounds r LEFT JOIN users u ON u.id=r.submitted_by_user_id AND u.workspace_id=r.workspace_id AND (u.role='owner' OR (u.role='lineman' AND u.booth_id=r.booth_id AND u.id=r.lineman_user_id)) WHERE r.submitted_by_user_id IS NOT NULL AND u.id IS NULL\nUNION ALL SELECT 'review actor',r.id FROM daily_rounds r WHERE (r.reopened_by_user_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM users u WHERE u.id=r.reopened_by_user_id AND u.workspace_id=r.workspace_id AND u.role='owner')) OR (r.corrected_by_user_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM users u WHERE u.id=r.corrected_by_user_id AND u.workspace_id=r.workspace_id AND u.role='owner'))\nUNION ALL SELECT 'retirement actor',p.id FROM return_product_presets p WHERE p.retired_by_user_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM users u WHERE u.id=p.retired_by_user_id AND u.workspace_id=p.workspace_id AND u.role='owner')"],
  ["IC-24", "Packet and roster parent scope", "SELECT 'customer_quantity_packets return_product_presets' AS issue, a.id FROM customer_quantity_packets a LEFT JOIN return_product_presets p ON p.workspace_id=a.workspace_id AND p.id=a.product_preset_id WHERE p.id IS NULL\nUNION ALL SELECT 'customer_quantity_packets customer_quantity_history' AS issue, a.id FROM customer_quantity_packets a LEFT JOIN customer_quantity_history p ON p.workspace_id=a.workspace_id AND p.id=a.quantity_history_id WHERE p.id IS NULL\nUNION ALL SELECT 'daily_round_customers daily_rounds' AS issue, a.id FROM daily_round_customers a LEFT JOIN daily_rounds p ON p.workspace_id=a.workspace_id AND p.id=a.daily_round_id WHERE p.id IS NULL\nUNION ALL SELECT 'daily_round_customers customers' AS issue, a.id FROM daily_round_customers a LEFT JOIN customers p ON p.workspace_id=a.workspace_id AND p.id=a.customer_id WHERE p.id IS NULL\nUNION ALL SELECT 'daily_round_customers customer_quantity_history' AS issue, a.id FROM daily_round_customers a LEFT JOIN customer_quantity_history p ON p.workspace_id=a.workspace_id AND p.id=a.quantity_history_id WHERE p.id IS NULL\nUNION ALL SELECT 'daily_round_customers customer_quantity_history' AS issue, a.id FROM daily_round_customers a LEFT JOIN customer_quantity_history p ON p.workspace_id=a.workspace_id AND p.customer_id=a.customer_id AND p.id=a.quantity_history_id WHERE p.id IS NULL\nUNION ALL SELECT 'daily_round_customer_packets daily_rounds' AS issue, a.id FROM daily_round_customer_packets a LEFT JOIN daily_rounds p ON p.workspace_id=a.workspace_id AND p.id=a.daily_round_id WHERE p.id IS NULL\nUNION ALL SELECT 'daily_round_customer_packets customers' AS issue, a.id FROM daily_round_customer_packets a LEFT JOIN customers p ON p.workspace_id=a.workspace_id AND p.id=a.customer_id WHERE p.id IS NULL\nUNION ALL SELECT 'daily_round_customer_packets return_product_presets' AS issue, a.id FROM daily_round_customer_packets a LEFT JOIN return_product_presets p ON p.workspace_id=a.workspace_id AND p.id=a.product_preset_id WHERE p.id IS NULL\nUNION ALL SELECT 'daily_customer_entries daily_rounds' AS issue, a.id FROM daily_customer_entries a LEFT JOIN daily_rounds p ON p.workspace_id=a.workspace_id AND p.id=a.daily_round_id WHERE p.id IS NULL\nUNION ALL SELECT 'daily_customer_entries customers' AS issue, a.id FROM daily_customer_entries a LEFT JOIN customers p ON p.workspace_id=a.workspace_id AND p.id=a.customer_id WHERE p.id IS NULL\nUNION ALL SELECT 'daily_absence_packets daily_rounds' AS issue, a.id FROM daily_absence_packets a LEFT JOIN daily_rounds p ON p.workspace_id=a.workspace_id AND p.id=a.daily_round_id WHERE p.id IS NULL\nUNION ALL SELECT 'daily_absence_packets customers' AS issue, a.id FROM daily_absence_packets a LEFT JOIN customers p ON p.workspace_id=a.workspace_id AND p.id=a.customer_id WHERE p.id IS NULL\nUNION ALL SELECT 'daily_absence_packets return_product_presets' AS issue, a.id FROM daily_absence_packets a LEFT JOIN return_product_presets p ON p.workspace_id=a.workspace_id AND p.id=a.product_preset_id WHERE p.id IS NULL\nUNION ALL SELECT 'daily_extra_sale_items daily_rounds' AS issue, a.id FROM daily_extra_sale_items a LEFT JOIN daily_rounds p ON p.workspace_id=a.workspace_id AND p.id=a.daily_round_id WHERE p.id IS NULL\nUNION ALL SELECT 'daily_extra_sale_items return_product_presets' AS issue, a.id FROM daily_extra_sale_items a LEFT JOIN return_product_presets p ON p.workspace_id=a.workspace_id AND p.id=a.product_preset_id WHERE p.id IS NULL\nUNION ALL SELECT 'daily_return_items daily_rounds' AS issue, a.id FROM daily_return_items a LEFT JOIN daily_rounds p ON p.workspace_id=a.workspace_id AND p.id=a.daily_round_id WHERE p.id IS NULL\nUNION ALL SELECT 'daily_return_items return_product_presets' AS issue, a.id FROM daily_return_items a LEFT JOIN return_product_presets p ON p.workspace_id=a.workspace_id AND p.id=a.product_preset_id WHERE p.id IS NULL"],
  ["IC-25", "Tenant-scoped uniqueness and migration", "SELECT 'booth name' AS issue,MIN(id) AS id FROM booths GROUP BY workspace_id,name COLLATE NOCASE HAVING COUNT(*)>1\nUNION ALL SELECT 'territory name',MIN(id) FROM territories GROUP BY booth_id,name COLLATE NOCASE HAVING COUNT(*)>1\nUNION ALL SELECT 'preset identity',MIN(id) FROM return_product_presets GROUP BY workspace_id,product_name COLLATE NOCASE,pack_size_ml HAVING COUNT(*)>1\nUNION ALL SELECT 'username',MIN(id) FROM users GROUP BY username COLLATE NOCASE HAVING COUNT(*)>1"]
];

function businessDate() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: config.businessTimeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const get = type => parts.find(part => part.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function runIntegrityChecks(db, { today = businessDate() } = {}) {
  return db.transaction(() => {
    const tenant = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='workspaces'").get();
    const results = (tenant ? [...checks, ...tenantChecks] : checks).map(([id, name, sql]) => {
      const stmt = db.prepare(sql);
      const rows = id === 'IC-19' ? stmt.all({ today }) : stmt.all();
      return { id, name, passed: rows.length === 0, failingCount: rows.length, sample: rows.slice(0, 5) };
    });
    const errors = [...db.pragma('foreign_key_check'), ...db.pragma('integrity_check').filter(row => row.integrity_check !== 'ok')];
    results.push({ id: 'IC-11', name: 'SQLite engine integrity', passed: errors.length === 0, failingCount: errors.length, sample: errors.slice(0, 5) });
    results.sort((a,b) => a.id.localeCompare(b.id));
    return { ok: results.every(check => check.passed), checks: results };
  })();
}

// Booth-scoped subset for API-038 (BR-036, AD-009): omits system-only IC-11/IC-20 and never exposes foreign IDs/counts.
const boothCustomerPredicate = (customerAlias = 'c') => `(
  EXISTS (
    SELECT 1 FROM customer_territory_history bh
    JOIN territories bt ON bt.workspace_id = bh.workspace_id AND bt.id = bh.territory_id
    WHERE bh.workspace_id = @workspaceId AND bh.customer_id = ${customerAlias}.id AND bt.booth_id = @boothId
      AND bh.effective_from <= @today AND (bh.effective_to IS NULL OR bh.effective_to >= @today)
  ) OR (
    NOT EXISTS (
      SELECT 1 FROM customer_territory_history bh
      WHERE bh.workspace_id = @workspaceId AND bh.customer_id = ${customerAlias}.id
        AND bh.effective_from <= @today AND (bh.effective_to IS NULL OR bh.effective_to >= @today)
    )
    AND EXISTS (
      SELECT 1 FROM territories bt
      WHERE bt.workspace_id = @workspaceId AND bt.id = ${customerAlias}.territory_id AND bt.booth_id = @boothId
    )
  )
)`;

const boothChecks = [
  ['IC-01', 'Round totals', `
    SELECT r.id FROM daily_rounds r
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId
      AND r.total_undelivered_ml IS NOT (
        SELECT COALESCE(SUM(e.undelivered_ml), 0) FROM daily_customer_entries e
        WHERE e.workspace_id = r.workspace_id AND e.daily_round_id = r.id
      )`],
  ['IC-02', 'Return totals', `
    SELECT r.id FROM daily_rounds r
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND (
      (r.return_entered = 1 AND r.actual_return_ml IS NOT (
        SELECT COALESCE(SUM(i.line_total_ml), 0) FROM daily_return_items i
        WHERE i.workspace_id = r.workspace_id AND i.daily_round_id = r.id
      ))
      OR (r.return_entered = 0 AND (r.actual_return_ml IS NOT NULL OR EXISTS (
        SELECT 1 FROM daily_return_items i
        WHERE i.workspace_id = r.workspace_id AND i.daily_round_id = r.id
      )))
    )`],
  ['IC-03', 'Expected return', `
    SELECT id FROM daily_rounds
    WHERE workspace_id = @workspaceId AND booth_id = @boothId AND (
      (expected_return_ml IS NOT NULL AND expected_return_ml != total_undelivered_ml - extra_sales_ml)
      OR (status IN ('submitted', 'reopened') AND extra_sales_ml > total_undelivered_ml)
    )`],
  ['IC-04', 'Difference and status', `
    SELECT id FROM daily_rounds
    WHERE workspace_id = @workspaceId AND booth_id = @boothId AND (
      difference_ml IS NOT (actual_return_ml - expected_return_ml)
      OR reconciliation_status != CASE
        WHEN actual_return_ml IS NULL OR expected_return_ml IS NULL THEN 'pending'
        WHEN actual_return_ml = expected_return_ml THEN 'matched'
        ELSE 'mismatch' END
    )`],
  ['IC-05', 'Submitted completeness', `
    SELECT id FROM daily_rounds
    WHERE workspace_id = @workspaceId AND booth_id = @boothId AND status = 'submitted'
      AND (return_entered = 0 OR expected_return_ml IS NULL OR actual_return_ml IS NULL)`],
  ['IC-06', 'Entry membership', `
    SELECT e.id FROM daily_customer_entries e
    JOIN daily_rounds r ON r.workspace_id = e.workspace_id AND r.id = e.daily_round_id
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND NOT (${eligible('e.customer_id', 'r', true)})`],
  ['IC-07', 'Entry bounds', `
    SELECT e.id FROM daily_customer_entries e
    JOIN daily_rounds r ON r.workspace_id = e.workspace_id AND r.id = e.daily_round_id
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND NOT (
      (e.absence_type = 'full' AND e.undelivered_ml = e.regular_quantity_ml_snapshot AND e.undelivered_ml > 0)
      OR (e.absence_type = 'partial' AND e.undelivered_ml > 0 AND e.undelivered_ml < e.regular_quantity_ml_snapshot)
    )`],
  ['IC-08', 'Assignment overlap', `
    SELECT 'assignment overlap' AS issue, a.id, b.id AS other_id FROM territory_assignments a
    JOIN territory_assignments b ON a.id < b.id AND a.workspace_id = b.workspace_id AND a.booth_id = b.booth_id
      AND (a.territory_id = b.territory_id OR a.lineman_user_id = b.lineman_user_id)
    WHERE a.workspace_id = @workspaceId AND a.booth_id = @boothId AND ${overlaps('a', 'b')}
    UNION ALL
    SELECT 'round assignment', r.id, NULL FROM daily_rounds r
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND NOT EXISTS (
      SELECT 1 FROM territory_assignments a
      WHERE a.workspace_id = r.workspace_id AND a.booth_id = r.booth_id
        AND a.territory_id = r.territory_id AND a.lineman_user_id = r.lineman_user_id
        AND ${covers('a', 'r.delivery_date')}
    )`],
  ['IC-09', 'Quantity overlap', `
    SELECT a.id, b.id AS other_id FROM customer_quantity_history a
    JOIN customer_quantity_history b ON a.id < b.id AND a.workspace_id = b.workspace_id AND a.customer_id = b.customer_id
    JOIN customers c ON c.workspace_id = a.workspace_id AND c.id = a.customer_id
    WHERE a.workspace_id = @workspaceId AND ${boothCustomerPredicate('c')} AND ${overlaps('a', 'b')}`],
  ['IC-10', 'Return line totals', `
    SELECT i.id FROM daily_return_items i
    JOIN daily_rounds r ON r.workspace_id = i.workspace_id AND r.id = i.daily_round_id
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId
      AND i.line_total_ml IS NOT i.unit_volume_ml * i.quantity_count`],
  ['IC-12', 'Territory history', `
    SELECT 'overlap' AS issue, a.id, b.id AS other_id FROM customer_territory_history a
    JOIN customer_territory_history b ON a.id < b.id AND a.workspace_id = b.workspace_id AND a.customer_id = b.customer_id
    JOIN customers c ON c.workspace_id = a.workspace_id AND c.id = a.customer_id
    WHERE a.workspace_id = @workspaceId AND ${boothCustomerPredicate('c')} AND ${overlaps('a', 'b')}
    UNION ALL
    SELECT 'customer history', c.id, NULL FROM customers c
    WHERE c.workspace_id = @workspaceId AND ${boothCustomerPredicate('c')} AND (
      (SELECT COUNT(*) FROM customer_territory_history h WHERE h.workspace_id = c.workspace_id AND h.customer_id = c.id AND h.effective_to IS NULL) != 1
      OR c.territory_id IS NOT (SELECT h.territory_id FROM customer_territory_history h WHERE h.workspace_id = c.workspace_id AND h.customer_id = c.id ORDER BY h.effective_from DESC, h.id DESC LIMIT 1)
      OR c.active_from IS NOT (SELECT MIN(h.effective_from) FROM customer_territory_history h WHERE h.workspace_id = c.workspace_id AND h.customer_id = c.id)
    )`],
  ['IC-13', 'Service periods', `
    SELECT 'overlap' AS issue, a.id, b.id AS other_id FROM customer_active_periods a
    JOIN customer_active_periods b ON a.id < b.id AND a.workspace_id = b.workspace_id AND a.customer_id = b.customer_id
    JOIN customers c ON c.workspace_id = a.workspace_id AND c.id = a.customer_id
    WHERE a.workspace_id = @workspaceId AND ${boothCustomerPredicate('c')} AND ${overlaps('a', 'b', 'active_from', 'active_until')}
    UNION ALL
    SELECT 'customer service', c.id, NULL FROM customers c
    WHERE c.workspace_id = @workspaceId AND ${boothCustomerPredicate('c')} AND (
      (SELECT COUNT(*) FROM customer_active_periods s WHERE s.workspace_id = c.workspace_id AND s.customer_id = c.id AND s.active_until IS NULL) != c.active
      OR c.active_from IS NOT (SELECT MIN(s.active_from) FROM customer_active_periods s WHERE s.workspace_id = c.workspace_id AND s.customer_id = c.id)
      OR c.active_until IS NOT (SELECT s.active_until FROM customer_active_periods s WHERE s.workspace_id = c.workspace_id AND s.customer_id = c.id ORDER BY s.active_from DESC, s.id DESC LIMIT 1)
    )`],
  ['IC-14', 'Return line presets', `
    SELECT i.id FROM daily_return_items i
    JOIN daily_rounds r ON r.workspace_id = i.workspace_id AND r.id = i.daily_round_id
    LEFT JOIN return_product_presets p ON p.workspace_id = i.workspace_id AND p.id = i.product_preset_id
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND p.id IS NULL`],
  ['IC-15', 'Requirement composition', `
    SELECT h.id FROM customer_quantity_history h
    JOIN customers c ON c.workspace_id = h.workspace_id AND c.id = h.customer_id
    WHERE h.workspace_id = @workspaceId AND ${boothCustomerPredicate('c')} AND (
      (h.composition_mode = 'packets' AND (
        h.quantity_ml IS NOT (SELECT SUM(p.unit_volume_ml * p.quantity_count) FROM customer_quantity_packets p WHERE p.workspace_id = h.workspace_id AND p.quantity_history_id = h.id)
        OR EXISTS (SELECT 1 FROM customer_quantity_packets p WHERE p.workspace_id = h.workspace_id AND p.quantity_history_id = h.id AND (
          typeof(p.quantity_count) != 'integer' OR p.quantity_count NOT BETWEEN 1 AND 1000 OR typeof(p.unit_volume_ml) != 'integer' OR p.unit_volume_ml NOT BETWEEN 1 AND 20000
        ))
        OR EXISTS (SELECT 1 FROM customer_quantity_packets p WHERE p.workspace_id = h.workspace_id AND p.quantity_history_id = h.id GROUP BY p.product_preset_id HAVING COUNT(*) > 1)
      ))
      OR (h.composition_mode = 'legacy' AND EXISTS (SELECT 1 FROM customer_quantity_packets p WHERE p.workspace_id = h.workspace_id AND p.quantity_history_id = h.id))
    )`],
  ['IC-16', 'Full roster snapshot', `
    SELECT 'allocation' AS issue, r.id AS round_id, NULL AS customer_id FROM daily_rounds r
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND r.quantity_mode = 'packets'
      AND r.allocated_ml IS NOT (SELECT COALESCE(SUM(c.regular_quantity_ml_snapshot), 0) FROM daily_round_customers c WHERE c.workspace_id = r.workspace_id AND c.daily_round_id = r.id)
    UNION ALL
    SELECT 'missing eligible customer', r.id, c.id FROM daily_rounds r
    JOIN customers c ON c.workspace_id = r.workspace_id
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND r.quantity_mode = 'packets'
      AND ${eligible('c.id', 'r', true)}
      AND NOT EXISTS (SELECT 1 FROM daily_round_customers s WHERE s.workspace_id = r.workspace_id AND s.daily_round_id = r.id AND s.customer_id = c.id)
    UNION ALL
    SELECT 'roster or requirement', r.id, s.customer_id FROM daily_round_customers s
    JOIN daily_rounds r ON r.workspace_id = s.workspace_id AND r.id = s.daily_round_id
    LEFT JOIN customer_quantity_history h ON h.workspace_id = s.workspace_id AND h.id = s.quantity_history_id
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND r.quantity_mode = 'packets' AND (
      NOT (${eligible('s.customer_id', 'r', true)}) OR h.id IS NULL OR h.customer_id != s.customer_id OR h.composition_mode != 'packets'
      OR NOT (${covers('h', 'r.delivery_date')}) OR s.regular_quantity_ml_snapshot IS NOT h.quantity_ml
      OR s.regular_quantity_ml_snapshot IS NOT (SELECT SUM(p.unit_volume_ml * p.quantity_count) FROM daily_round_customer_packets p WHERE p.workspace_id = r.workspace_id AND p.daily_round_id = r.id AND p.customer_id = s.customer_id)
      OR EXISTS (SELECT product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM customer_quantity_packets WHERE workspace_id = r.workspace_id AND quantity_history_id = s.quantity_history_id
        EXCEPT SELECT product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM daily_round_customer_packets WHERE workspace_id = r.workspace_id AND daily_round_id = r.id AND customer_id = s.customer_id)
      OR EXISTS (SELECT product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM daily_round_customer_packets WHERE workspace_id = r.workspace_id AND daily_round_id = r.id AND customer_id = s.customer_id
        EXCEPT SELECT product_preset_id, product_name_snapshot, unit_volume_ml, quantity_count FROM customer_quantity_packets WHERE workspace_id = r.workspace_id AND quantity_history_id = s.quantity_history_id)
    )`],
  ['IC-17', 'Customer packet bounds', `
    SELECT 'absence parent' AS issue, e.id FROM daily_customer_entries e
    JOIN daily_rounds r ON r.workspace_id = e.workspace_id AND r.id = e.daily_round_id
    LEFT JOIN daily_round_customers c ON c.workspace_id = e.workspace_id AND c.daily_round_id = e.daily_round_id AND c.customer_id = e.customer_id
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND r.quantity_mode = 'packets' AND (
      c.id IS NULL OR e.regular_quantity_ml_snapshot IS NOT c.regular_quantity_ml_snapshot
      OR e.undelivered_ml IS NOT (SELECT SUM(a.quantity_count * p.unit_volume_ml) FROM daily_absence_packets a
        JOIN daily_round_customer_packets p ON p.workspace_id = a.workspace_id AND p.daily_round_id = a.daily_round_id AND p.customer_id = a.customer_id AND p.product_preset_id = a.product_preset_id
        WHERE a.workspace_id = e.workspace_id AND a.daily_round_id = e.daily_round_id AND a.customer_id = e.customer_id)
      OR e.absence_type IS NOT CASE WHEN e.undelivered_ml = e.regular_quantity_ml_snapshot THEN 'full' ELSE 'partial' END
      OR e.undelivered_ml <= 0 OR e.undelivered_ml > e.regular_quantity_ml_snapshot
    )
    UNION ALL
    SELECT 'absence packet', a.id FROM daily_absence_packets a
    JOIN daily_rounds r ON r.workspace_id = a.workspace_id AND r.id = a.daily_round_id
    LEFT JOIN daily_round_customer_packets p ON p.workspace_id = a.workspace_id AND p.daily_round_id = a.daily_round_id AND p.customer_id = a.customer_id AND p.product_preset_id = a.product_preset_id
    LEFT JOIN daily_customer_entries e ON e.workspace_id = a.workspace_id AND e.daily_round_id = a.daily_round_id AND e.customer_id = a.customer_id
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND r.quantity_mode = 'packets'
      AND (p.id IS NULL OR e.id IS NULL OR a.quantity_count > p.quantity_count OR typeof(a.quantity_count) != 'integer' OR a.quantity_count < 1)`],
  ['IC-18', 'Extra-sale packet pool', `
    WITH pool AS (
      SELECT a.daily_round_id, a.product_preset_id, SUM(a.quantity_count) AS available
      FROM daily_absence_packets a
      JOIN daily_rounds dr ON dr.workspace_id = a.workspace_id AND dr.id = a.daily_round_id
      WHERE dr.workspace_id = @workspaceId AND dr.booth_id = @boothId
      GROUP BY a.daily_round_id, a.product_preset_id
    ),
    invalid AS (
      SELECT e.daily_round_id FROM daily_extra_sale_items e
      JOIN daily_rounds dr ON dr.workspace_id = e.workspace_id AND dr.id = e.daily_round_id
      LEFT JOIN pool p ON p.daily_round_id = e.daily_round_id AND p.product_preset_id = e.product_preset_id
      WHERE dr.workspace_id = @workspaceId AND dr.booth_id = @boothId
        AND (e.quantity_count > COALESCE(p.available, 0) OR typeof(e.quantity_count) != 'integer' OR e.quantity_count < 1)
    )
    SELECT r.id FROM daily_rounds r
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND r.quantity_mode = 'packets' AND (
      r.extra_sales_ml IS NOT (SELECT COALESCE(SUM(e.quantity_count * e.unit_volume_ml), 0) FROM daily_extra_sale_items e WHERE e.workspace_id = r.workspace_id AND e.daily_round_id = r.id)
      OR ((r.extra_sales_ml > r.total_undelivered_ml OR EXISTS (SELECT 1 FROM invalid i WHERE i.daily_round_id = r.id))
        AND (r.status != 'draft' OR r.expected_return_ml IS NOT NULL OR r.difference_ml IS NOT NULL OR r.reconciliation_status != 'pending'))
    )`],
  ['IC-19', 'Catalogue identity and legacy', `
    WITH snapshots AS (
      SELECT 'requirement' AS source, q.id, q.product_preset_id, q.product_name_snapshot, q.unit_volume_ml
      FROM customer_quantity_packets q
      JOIN customer_quantity_history h ON h.workspace_id = q.workspace_id AND h.id = q.quantity_history_id
      JOIN customers c ON c.workspace_id = h.workspace_id AND c.id = h.customer_id
      WHERE q.workspace_id = @workspaceId AND ${boothCustomerPredicate('c')}
      UNION ALL
      SELECT 'roster', p.id, p.product_preset_id, p.product_name_snapshot, p.unit_volume_ml
      FROM daily_round_customer_packets p
      JOIN daily_rounds r ON r.workspace_id = p.workspace_id AND r.id = p.daily_round_id
      WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId
      UNION ALL
      SELECT 'extra sale', e.id, e.product_preset_id, e.product_name_snapshot, e.unit_volume_ml
      FROM daily_extra_sale_items e
      JOIN daily_rounds r ON r.workspace_id = e.workspace_id AND r.id = e.daily_round_id
      WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId
      UNION ALL
      SELECT 'return', i.id, i.product_preset_id, i.product_name_snapshot, i.unit_volume_ml
      FROM daily_return_items i
      JOIN daily_rounds r ON r.workspace_id = i.workspace_id AND r.id = i.daily_round_id
      WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId
    )
    SELECT s.source AS issue, s.id FROM snapshots s
    LEFT JOIN return_product_presets p ON p.workspace_id = @workspaceId AND p.id = s.product_preset_id
    WHERE p.id IS NULL OR s.product_name_snapshot COLLATE BINARY IS NOT p.product_name COLLATE BINARY OR s.unit_volume_ml IS NOT p.pack_size_ml
    UNION ALL
    SELECT 'unavailable required preset', p.id FROM return_product_presets p
    WHERE p.workspace_id = @workspaceId AND (p.active = 0 OR p.retired_at IS NOT NULL)
      AND EXISTS (
        SELECT 1 FROM customer_quantity_packets q
        JOIN customer_quantity_history h ON h.workspace_id = q.workspace_id AND h.id = q.quantity_history_id
        JOIN customers c ON c.workspace_id = h.workspace_id AND c.id = h.customer_id
        WHERE q.workspace_id = p.workspace_id AND q.product_preset_id = p.id
          AND (h.effective_to IS NULL OR h.effective_to >= @today)
          AND ${boothCustomerPredicate('c')}
      )
    UNION ALL
    SELECT 'retired active preset', id FROM return_product_presets
    WHERE workspace_id = @workspaceId AND retired_at IS NOT NULL AND active = 1
    UNION ALL
    SELECT 'incomplete packet roster', r.id FROM daily_rounds r
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND r.quantity_mode = 'packets' AND (
      r.allocated_ml IS NOT (SELECT COALESCE(SUM(c.regular_quantity_ml_snapshot), 0) FROM daily_round_customers c WHERE c.workspace_id = r.workspace_id AND c.daily_round_id = r.id)
      OR EXISTS (SELECT 1 FROM daily_round_customers c WHERE c.workspace_id = r.workspace_id AND c.daily_round_id = r.id AND c.regular_quantity_ml_snapshot IS NOT (
        SELECT SUM(p.unit_volume_ml * p.quantity_count) FROM daily_round_customer_packets p WHERE p.workspace_id = r.workspace_id AND p.daily_round_id = r.id AND p.customer_id = c.customer_id
      ))
    )
    UNION ALL
    SELECT 'legacy packet children', r.id FROM daily_rounds r
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND r.quantity_mode = 'legacy' AND (
      EXISTS (SELECT 1 FROM daily_round_customer_packets p WHERE p.workspace_id = r.workspace_id AND p.daily_round_id = r.id)
      OR EXISTS (SELECT 1 FROM daily_absence_packets p WHERE p.workspace_id = r.workspace_id AND p.daily_round_id = r.id)
      OR EXISTS (SELECT 1 FROM daily_extra_sale_items p WHERE p.workspace_id = r.workspace_id AND p.daily_round_id = r.id)
    )`],
  ['IC-21', 'Territory and assignment scope', `
    SELECT 'territory' AS issue, t.id FROM territories t
    LEFT JOIN booths b ON b.id = t.booth_id AND b.workspace_id = t.workspace_id
    WHERE t.workspace_id = @workspaceId AND t.booth_id = @boothId AND b.id IS NULL
    UNION ALL
    SELECT 'assignment', a.id FROM territory_assignments a
    LEFT JOIN territories t ON t.id = a.territory_id AND t.workspace_id = a.workspace_id AND t.booth_id = a.booth_id
    LEFT JOIN users u ON u.id = a.lineman_user_id AND u.workspace_id = a.workspace_id AND u.booth_id = a.booth_id AND u.role = 'lineman'
    WHERE a.workspace_id = @workspaceId AND a.booth_id = @boothId AND (t.id IS NULL OR u.id IS NULL)`],
  ['IC-22', 'Customer membership scope', `
    SELECT 'customer territory' AS issue, c.id FROM customers c
    LEFT JOIN territories t ON t.id = c.territory_id AND t.workspace_id = c.workspace_id
    WHERE c.workspace_id = @workspaceId AND ${boothCustomerPredicate('c')} AND t.id IS NULL
    UNION ALL
    SELECT 'membership', h.id FROM customer_territory_history h
    JOIN customers c ON c.workspace_id = h.workspace_id AND c.id = h.customer_id
    LEFT JOIN territories t ON t.id = h.territory_id AND t.workspace_id = h.workspace_id
    WHERE h.workspace_id = @workspaceId AND ${boothCustomerPredicate('c')} AND t.id IS NULL
    UNION ALL
    SELECT 'service period', c.id FROM customers c
    WHERE c.workspace_id = @workspaceId AND ${boothCustomerPredicate('c')} AND EXISTS (
      SELECT 1 FROM customer_active_periods h
      WHERE h.customer_id = c.id AND h.workspace_id <> c.workspace_id
    )
    UNION ALL
    SELECT 'requirement', c.id FROM customers c
    WHERE c.workspace_id = @workspaceId AND ${boothCustomerPredicate('c')} AND EXISTS (
      SELECT 1 FROM customer_quantity_history h
      WHERE h.customer_id = c.id AND h.workspace_id <> c.workspace_id
    )`],
  ['IC-23', 'Historical round ownership and actors', `
    SELECT 'round' AS issue, r.id FROM daily_rounds r
    LEFT JOIN territories t ON t.id = r.territory_id AND t.workspace_id = r.workspace_id AND t.booth_id = r.booth_id
    LEFT JOIN users u ON u.id = r.lineman_user_id AND u.workspace_id = r.workspace_id AND u.booth_id = r.booth_id AND u.role = 'lineman'
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND (t.id IS NULL OR u.id IS NULL)
    UNION ALL
    SELECT 'creator', r.id FROM daily_rounds r
    LEFT JOIN users u ON u.id = r.created_by_user_id AND u.workspace_id = r.workspace_id AND (u.role = 'owner' OR (u.role = 'lineman' AND u.booth_id = r.booth_id AND u.id = r.lineman_user_id))
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND u.id IS NULL
    UNION ALL
    SELECT 'submitter', r.id FROM daily_rounds r
    LEFT JOIN users u ON u.id = r.submitted_by_user_id AND u.workspace_id = r.workspace_id AND (u.role = 'owner' OR (u.role = 'lineman' AND u.booth_id = r.booth_id AND u.id = r.lineman_user_id))
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND r.submitted_by_user_id IS NOT NULL AND u.id IS NULL
    UNION ALL
    SELECT 'review actor', r.id FROM daily_rounds r
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND (
      (r.reopened_by_user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = r.reopened_by_user_id AND u.workspace_id = r.workspace_id AND u.role = 'owner'))
      OR (r.corrected_by_user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = r.corrected_by_user_id AND u.workspace_id = r.workspace_id AND u.role = 'owner'))
    )
    UNION ALL
    SELECT 'retirement actor', p.id FROM return_product_presets p
    WHERE p.workspace_id = @workspaceId AND p.retired_by_user_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = p.retired_by_user_id AND u.workspace_id = p.workspace_id AND u.role = 'owner')`],
  ['IC-24', 'Packet and roster parent scope', `
    SELECT 'customer_quantity_packets return_product_presets' AS issue, a.id FROM customer_quantity_packets a
    JOIN customer_quantity_history h ON h.workspace_id = a.workspace_id AND h.id = a.quantity_history_id
    JOIN customers c ON c.workspace_id = h.workspace_id AND c.id = h.customer_id
    LEFT JOIN return_product_presets p ON p.workspace_id = a.workspace_id AND p.id = a.product_preset_id
    WHERE a.workspace_id = @workspaceId AND ${boothCustomerPredicate('c')} AND p.id IS NULL
    UNION ALL
    SELECT 'daily_round_customers customers', a.id FROM daily_round_customers a
    JOIN daily_rounds r ON r.workspace_id = a.workspace_id AND r.id = a.daily_round_id
    LEFT JOIN customers p ON p.workspace_id = a.workspace_id AND p.id = a.customer_id
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND p.id IS NULL
    UNION ALL
    SELECT 'daily_round_customers customer_quantity_history', a.id FROM daily_round_customers a
    JOIN daily_rounds r ON r.workspace_id = a.workspace_id AND r.id = a.daily_round_id
    LEFT JOIN customer_quantity_history p ON p.workspace_id = a.workspace_id AND p.customer_id = a.customer_id AND p.id = a.quantity_history_id
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND p.id IS NULL
    UNION ALL
    SELECT 'daily_round_customer_packets return_product_presets', a.id FROM daily_round_customer_packets a
    JOIN daily_rounds r ON r.workspace_id = a.workspace_id AND r.id = a.daily_round_id
    LEFT JOIN return_product_presets p ON p.workspace_id = a.workspace_id AND p.id = a.product_preset_id
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND p.id IS NULL
    UNION ALL
    SELECT 'daily_customer_entries customers', a.id FROM daily_customer_entries a
    JOIN daily_rounds r ON r.workspace_id = a.workspace_id AND r.id = a.daily_round_id
    LEFT JOIN customers p ON p.workspace_id = a.workspace_id AND p.id = a.customer_id
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND p.id IS NULL
    UNION ALL
    SELECT 'daily_absence_packets return_product_presets', a.id FROM daily_absence_packets a
    JOIN daily_rounds r ON r.workspace_id = a.workspace_id AND r.id = a.daily_round_id
    LEFT JOIN return_product_presets p ON p.workspace_id = a.workspace_id AND p.id = a.product_preset_id
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND p.id IS NULL
    UNION ALL
    SELECT 'daily_extra_sale_items return_product_presets', a.id FROM daily_extra_sale_items a
    JOIN daily_rounds r ON r.workspace_id = a.workspace_id AND r.id = a.daily_round_id
    LEFT JOIN return_product_presets p ON p.workspace_id = a.workspace_id AND p.id = a.product_preset_id
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND p.id IS NULL
    UNION ALL
    SELECT 'daily_return_items return_product_presets', a.id FROM daily_return_items a
    JOIN daily_rounds r ON r.workspace_id = a.workspace_id AND r.id = a.daily_round_id
    LEFT JOIN return_product_presets p ON p.workspace_id = a.workspace_id AND p.id = a.product_preset_id
    WHERE r.workspace_id = @workspaceId AND r.booth_id = @boothId AND p.id IS NULL`],
  ['IC-25', 'Tenant-scoped uniqueness and migration', `
    SELECT 'territory name' AS issue, MIN(id) AS id FROM territories
    WHERE workspace_id = @workspaceId AND booth_id = @boothId
    GROUP BY booth_id, name COLLATE NOCASE HAVING COUNT(*) > 1
    UNION ALL
    SELECT 'preset identity', MIN(id) FROM return_product_presets
    WHERE workspace_id = @workspaceId
    GROUP BY workspace_id, product_name COLLATE NOCASE, pack_size_ml HAVING COUNT(*) > 1`],
];

export function runBoothIntegrityChecks(db, scope, { today = businessDate() } = {}) {
  return db.transaction(() => {
    const booth = db.prepare('SELECT id, name FROM booths WHERE workspace_id = ? AND id = ?')
      .get(scope.workspaceId, scope.boothId);
    const params = { workspaceId: scope.workspaceId, boothId: scope.boothId, today };
    const results = boothChecks.map(([id, name, sql]) => {
      const rows = db.prepare(sql).all(params);
      return { id, name, passed: rows.length === 0, failingCount: rows.length, sample: rows.slice(0, 5) };
    });
    results.sort((a, b) => a.id.localeCompare(b.id));
    return {
      boothId: scope.boothId,
      boothName: booth?.name ?? null,
      ok: results.every(check => check.passed),
      checkedAt: new Date().toISOString(),
      checks: results,
    };
  })();
}
