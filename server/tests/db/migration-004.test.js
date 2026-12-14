import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { runIntegrityChecks, runBoothIntegrityChecks } from '../../src/db/integrity.js';
import { withTransaction } from '../../src/db/transaction.js';
import { seedTenantDemo } from '../../scripts/seed-demo.js';

function setup(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'dairytrack-mig004-'));
  const db = openDatabase(path.join(dir, 'test.db'));
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const backupDir = path.join(dir, 'backups');
  runMigrations(db, { targetVersion: 3, backupDir, allowTenantMigration: true });
  return { db, backupDir };
}

test('004 migrates schema cleanly, adds F02/F14/F15 columns/tables, and is idempotent', (t) => {
  const { db, backupDir } = setup(t);
  runMigrations(db, { backupDir, allowTenantMigration: true });
  const versions = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map(r => r.version);
  assert.deepEqual(versions, [1, 2, 3, 4]);

  const idempTable = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='idempotency_keys'").get();
  assert.equal(idempTable?.name, 'idempotency_keys');

  const customerCols = db.pragma('table_info(customers)').map(c => c.name);
  assert.equal(customerCols.includes('row_version'), true);

  const roundCols = db.pragma('table_info(daily_rounds)').map(c => c.name);
  assert.equal(roundCols.includes('return_recheck_required'), true);

  withTransaction(db, () => seedTenantDemo(db));
  assert.equal(runIntegrityChecks(db, { today: '2026-12-14' }).ok, true);

  // Idempotent rerun
  runMigrations(db, { backupDir, allowTenantMigration: true });
  assert.equal(runIntegrityChecks(db, { today: '2026-12-14' }).ok, true);
});

test('runBoothIntegrityChecks omits IC-11/IC-20 and isolates failures to the affected booth only', (t) => {
  const { db, backupDir } = setup(t);
  runMigrations(db, { backupDir, allowTenantMigration: true });
  withTransaction(db, () => seedTenantDemo(db));

  const a1 = db.prepare("SELECT id, workspace_id FROM booths WHERE name = 'Booth 1' ORDER BY id LIMIT 1").get();
  const a2 = db.prepare('SELECT id, workspace_id FROM booths WHERE workspace_id = ? AND id <> ?').get(a1.workspace_id, a1.id);
  const b1 = db.prepare('SELECT id, workspace_id FROM booths WHERE workspace_id <> ? ORDER BY id LIMIT 1').get(a1.workspace_id);

  // Corrupt a round total in A2 and a round total in B1
  db.prepare('UPDATE daily_rounds SET total_undelivered_ml = total_undelivered_ml + 1 WHERE workspace_id = ? AND booth_id = ?')
    .run(a2.workspace_id, a2.id);
  db.prepare('UPDATE daily_rounds SET total_undelivered_ml = total_undelivered_ml + 1 WHERE workspace_id = ? AND booth_id = ?')
    .run(b1.workspace_id, b1.id);

  const a1Report = runBoothIntegrityChecks(db, { workspaceId: a1.workspace_id, boothId: a1.id }, { today: '2026-12-14' });
  assert.equal(a1Report.checks.some(c => c.id === 'IC-11'), false);
  assert.equal(a1Report.checks.some(c => c.id === 'IC-20'), false);
  assert.equal(a1Report.ok, true);
  assert.equal(a1Report.boothId, a1.id);

  const a2Report = runBoothIntegrityChecks(db, { workspaceId: a2.workspace_id, boothId: a2.id }, { today: '2026-12-14' });
  assert.equal(a2Report.ok, false);
  const ic01 = a2Report.checks.find(c => c.id === 'IC-01');
  assert.equal(ic01.passed, false);
  assert.ok(ic01.failingCount >= 1);
  // Ensure sample only contains A2 round IDs, never B1 round IDs
  const b1RoundIds = new Set(db.prepare('SELECT id FROM daily_rounds WHERE booth_id = ?').all(b1.id).map(r => r.id));
  for (const row of ic01.sample) {
    assert.equal(b1RoundIds.has(row.id), false);
  }
});

test('004 preserves existing 003 customer and daily history with safe defaults', (t) => {
  const { db, backupDir } = setup(t);
  withTransaction(db, () => seedTenantDemo(db));
  const before = ['customers', 'daily_rounds'].map(table => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all());
  runMigrations(db, { backupDir });
  assert.deepEqual(db.prepare('SELECT * FROM customers ORDER BY id').all(),
    before[0].map(row => ({ ...row, row_version: 1 })));
  assert.deepEqual(db.prepare('SELECT * FROM daily_rounds ORDER BY id').all(),
    before[1].map(row => ({ ...row, return_recheck_required: 0 })));
  assert.equal(runIntegrityChecks(db).ok, true);
});
