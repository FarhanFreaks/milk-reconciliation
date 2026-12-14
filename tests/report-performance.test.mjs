import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestServer, DEFAULT_PASSWORD } from './helpers/harness.mjs';
import { hashPassword } from '../server/src/services/passwordService.js';
import { OwnerReportRepository } from '../server/src/repositories/ownerReportRepository.js';

// Fresh migrated database only. Twelve customers per route with a rotating
// full absence each day, matched by one physical 500 ml return packet.
function seedThreeYears(db, passwordHash) {
  db.exec(`
    INSERT INTO workspaces (id, name, created_at, updated_at)
    VALUES (1, 'Benchmark', '2023-01-01', '2023-01-01');
    INSERT INTO booths (id, workspace_id, name, created_at, updated_at)
    VALUES (1, 1, 'Benchmark', '2023-01-01', '2023-01-01');
    INSERT INTO return_product_presets (id, workspace_id, product_name, pack_size_ml, sort_order, created_at)
    VALUES (1, 1, 'Milk', 500, 1, '2023-01-01');

    WITH RECURSIVE routes(id) AS (
      SELECT 1 UNION ALL SELECT id + 1 FROM routes WHERE id < 50
    )
    INSERT INTO territories (workspace_id, booth_id, id, name, created_at, updated_at)
    SELECT 1, 1, id, 'Route ' || id, '2023-01-01', '2023-01-01' FROM routes;
  `);
  db.prepare(`
    INSERT INTO users (workspace_id, booth_id, username, display_name, password_hash, role, created_at, updated_at)
    SELECT 1, 1, 'worker' || id, name, ?, 'lineman', created_at, updated_at FROM territories
    UNION ALL SELECT 1, NULL, 'benchmark', 'Benchmark', ?, 'owner', '2023-01-01', '2023-01-01'
  `).run(passwordHash, passwordHash);
  db.exec(`
    INSERT INTO territory_assignments (workspace_id, booth_id, territory_id, lineman_user_id, effective_from, created_at)
    SELECT 1, 1, t.id, u.id, t.created_at, t.created_at
    FROM territories t JOIN users u ON u.username = 'worker' || t.id;

    WITH RECURSIVE people(id) AS (
      SELECT 1 UNION ALL SELECT id + 1 FROM people WHERE id < 600
    )
    INSERT INTO customers (workspace_id, id, name, territory_id, active_from, created_at, updated_at)
    SELECT 1, id, 'Customer ' || id, 1 + (id - 1) / 12, '2023-01-01', '2023-01-01', '2023-01-01'
    FROM people;
    INSERT INTO customer_territory_history (workspace_id, customer_id, territory_id, effective_from, created_at)
    SELECT 1, id, territory_id, active_from, created_at FROM customers;
    INSERT INTO customer_active_periods (workspace_id, customer_id, active_from, created_at)
    SELECT 1, id, active_from, created_at FROM customers;
    INSERT INTO customer_quantity_history (workspace_id, id, customer_id, quantity_ml, composition_mode, effective_from, created_at)
    SELECT 1, id, id, 500, 'packets', active_from, created_at FROM customers;
    INSERT INTO customer_quantity_packets (workspace_id, quantity_history_id, product_preset_id,
      product_name_snapshot, unit_volume_ml, quantity_count)
    SELECT 1, id, 1, 'Milk', 500, 1 FROM customers;

    WITH RECURSIVE days(day) AS (
      SELECT '2023-01-01' UNION ALL SELECT date(day, '+1 day') FROM days WHERE day < '2025-12-31'
    )
    INSERT INTO daily_rounds (workspace_id, booth_id, territory_id, delivery_date, lineman_user_id,
      status, allocated_ml, quantity_mode, total_undelivered_ml, expected_return_ml, return_entered,
      actual_return_ml, difference_ml, reconciliation_status, created_by_user_id, created_at, updated_at,
      submitted_by_user_id, submitted_at)
    SELECT 1, 1, territory_id, day, lineman_user_id, 'submitted', 6000, 'packets', 500, 500, 1, 500,
      0, 'matched', lineman_user_id, day, day, lineman_user_id, day
    FROM days CROSS JOIN territory_assignments;
    INSERT INTO daily_round_customers (workspace_id, daily_round_id, customer_id, quantity_history_id, regular_quantity_ml_snapshot)
    SELECT 1, r.id, c.id, c.id, 500
    FROM daily_rounds r JOIN customers c ON c.territory_id = r.territory_id;
    INSERT INTO daily_round_customer_packets (workspace_id, daily_round_id, customer_id, product_preset_id,
      product_name_snapshot, unit_volume_ml, quantity_count)
    SELECT 1, daily_round_id, customer_id, 1, 'Milk', 500, 1 FROM daily_round_customers;
    INSERT INTO daily_customer_entries (workspace_id, daily_round_id, customer_id,
      regular_quantity_ml_snapshot, undelivered_ml, absence_type, created_at, updated_at)
    SELECT 1, id, (territory_id - 1) * 12 + (CAST(julianday(delivery_date) AS INTEGER) % 12) + 1,
      500, 500, 'full', delivery_date, delivery_date FROM daily_rounds;
    INSERT INTO daily_absence_packets (workspace_id, daily_round_id, customer_id, product_preset_id, quantity_count)
    SELECT 1, daily_round_id, customer_id, 1, 1 FROM daily_customer_entries;
    INSERT INTO daily_return_items (workspace_id, daily_round_id, line_no, product_preset_id, product_name_snapshot,
      unit_volume_ml, quantity_count, line_total_ml)
    SELECT 1, id, 1, 1, 'Milk', 500, 1, 500 FROM daily_rounds;
  `);
}

function checkPlans(t, db) {
  // Explain the live repository SQL with its real parameter bindings.
  const plans = [];
  const prepare = sql => {
    function capture(...args) {
      plans.push(db.prepare('EXPLAIN QUERY PLAN ' + sql).all(...args));
    }
    return { get: capture, all: capture };
  };
  const repository = new OwnerReportRepository({ prepare }, { workspaceId: 1, boothId: 1 });
  repository.hasInconsistentAbsenceTotals('2025-12-01', '2025-12-31', null);
  repository.absences('2025-12-01', '2025-12-31', null, null);
  assert.equal(plans.length, 2);
  for (const plan of plans) {
    for (const { detail } of plan) t.diagnostic(detail);
    assert.ok(plan.some(row => /SEARCH entry USING .*INDEX.*daily_round_id=/.test(row.detail)));
    assert.ok(!plan.some(row => /SCAN (entry|daily_customer_entries)\b/.test(row.detail)));
  }
}

test('TC-174 three years of submitted rounds, indexed monthly absence report and sub-second responses', async t => {
  const { db, api, loginAs } = await createTestServer(t, { seed: false, initialNow: '2025-12-31T06:00:00Z' });
  db.transaction(seedThreeYears).immediate(db, await hashPassword(DEFAULT_PASSWORD));
  assert.equal(db.prepare('SELECT COUNT(*) FROM daily_rounds').pluck().get(), 54800);
  assert.equal(db.prepare('SELECT COUNT(*) FROM daily_round_customers').pluck().get(), 657600);
  const { cookie } = await loginAs('owner', 'benchmark');
  const timings = [];
  async function timed(route) {
    const start = performance.now();
    const result = await api('/api/booths/1/' + route, { cookie });
    const elapsed = performance.now() - start;
    timings.push(elapsed);
    t.diagnostic(`${route} ${elapsed.toFixed(1)} ms`);
    assert.equal(result.status, 200);
    return result.data;
  }
  const dashboard = await timed('dashboard');
  const report = await timed('reports/absences?referenceMonth=2025-12');
  const daily = await timed('reconciliation?date=2025-12-31');
  assert.equal(dashboard.summary.submitted, 50);
  assert.equal(dashboard.monthlyError, null);
  assert.equal(report.rows.length, 600);
  assert.equal(report.rows.reduce((sum, customer) => sum + customer.completeAbsenceDays, 0), 1550);
  assert.equal(daily.items.length, 50);
  checkPlans(t, db);
  assert.ok(timings.every(time => time < 1000));
});
