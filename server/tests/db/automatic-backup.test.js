import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { seedTenantDemo } from '../../scripts/seed-demo.js';
import { UserRepository, publicUser } from '../../src/repositories/userRepository.js';
import { OwnerReportService } from '../../src/services/ownerReportService.js';
import { SessionService } from '../../src/services/sessionService.js';
import { restoreBackup } from '../../scripts/restore-db.js';
import { openDatabase } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { ensureDailyBackup } from '../../src/services/backupService.js';

function setup(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'dairytrack-schedule-'));
  const backupDir = path.join(dir, 'backups');
  const db = openDatabase(path.join(dir, 'test.db'));
  t.after(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  runMigrations(db, { backupDir });
  return { db, backupDir };
}

test('TC-135 daily backup survives restart, observes local date and protects unrelated files', t => {
  const { db, backupDir } = setup(t);
  const now = Date.parse('2026-12-01T18:29:00Z');
  const first = ensureDailyBackup(db, { backupDir, now });
  assert.equal(statSync(path.join(backupDir, first.fileName)).mode & 0o777, 0o600);
  const unrelated = path.join(backupDir, 'auto-000.db');
  writeFileSync(unrelated, 'keep');
  db.close();
  const reopened = openDatabase(db.name);
  t.after(() => reopened.close());
  assert.equal(ensureDailyBackup(reopened, { backupDir, now }), undefined);
  for (let day = 0; day < 15; day++) {
    assert.ok(ensureDailyBackup(reopened, { backupDir, now: now + 60000 + 86400000 * day }));
  }
  assert.equal(existsSync(unrelated), true);
  assert.equal(existsSync(path.join(backupDir, first.fileName)), false);
  assert.equal(readdirSync(backupDir).filter(name => name.startsWith('auto-') && name !== 'auto-000.db').length, 14);
});

test('TC-136 restore refuses active WAL, preserves pre-restore data and rejects unknown schema', t => {
  const { db, backupDir } = setup(t);
  const backupPath = path.join(backupDir, ensureDailyBackup(db, { backupDir }).fileName);
  const targetDbPath = db.name;
  db.exec('CREATE TABLE marker(n INTEGER); INSERT INTO marker VALUES (73)');
  // Use a distinct process because SQLite locks operate per process.
  const script = fileURLToPath(new URL('../../scripts/restore-db.js', import.meta.url));
  const refused = spawnSync(process.execPath, [script, backupPath], {
    env: { ...process.env, DB_PATH: targetDbPath, BACKUP_DIR: backupDir }, encoding: 'utf8',
  });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /busy or in use/i);
  assert.equal(db.prepare('SELECT n FROM marker').get().n, 73);
  db.close();
  const { safetyPath } = restoreBackup({ backupPath, targetDbPath, backupDir });
  assert.equal(path.dirname(safetyPath), backupDir);
  const original = openDatabase(safetyPath);
  assert.equal(original.prepare('SELECT n FROM marker').get().n, 73);
  original.exec("INSERT INTO schema_migrations VALUES (999, 'future', 'unknown')");
  original.close();
  assert.throws(() => restoreBackup({ backupPath: safetyPath, targetDbPath }), /migration history/);
  const restored = openDatabase(targetDbPath);
  assert.equal(restored.prepare("SELECT name FROM sqlite_master WHERE name = 'marker'").get(), undefined);
  restored.close();
});

test('TC-025 restore retains November report without reviving revoked sessions', t => {
  const { db, backupDir } = setup(t);
  db.transaction(() => seedTenantDemo(db)).immediate();
  const users = new UserRepository(db);
  const owner = publicUser(users.findForLogin('owner'));
  const scope = { boothId: users.findForLogin('lineman1').booth_id };
  const clock = () => Date.parse('2026-12-15T06:00:00Z');
  const report = connection => new OwnerReportService(connection, owner, scope, { clock })
    .absenceReport({ referenceMonth: '2026-11' });
  const before = report(db);
  const sessions = new SessionService(db);
  const token = sessions.issue(owner);
  const backupPath = path.join(backupDir, ensureDailyBackup(db, { backupDir }).fileName);
  sessions.revoke(token);
  const targetDbPath = path.join(path.dirname(db.name), 'recovered.db');
  const result = restoreBackup({ backupPath, targetDbPath, backupDir });
  assert.equal(result.revokedSessions, 1);
  const restored = openDatabase(targetDbPath);
  t.after(() => restored.close());
  assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
  assert.deepEqual(report(restored), before);
});
