import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { runIntegrityChecks } from '../../src/db/integrity.js';
import { withTransaction } from '../../src/db/transaction.js';
import { seedTenantDemo } from '../../scripts/seed-demo.js';

test('IC-01 detects corrupted round totals without an application database', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'dairytrack-'));
  let db;
  try {
    db = openDatabase(path.join(directory,'test.db'));
    runMigrations(db,{backupDir:path.join(directory,'backups'),allowTenantMigration:true});
    withTransaction(db,()=>seedTenantDemo(db));
    assert.equal(runIntegrityChecks(db).ok,true);
    const result=db.prepare('UPDATE daily_rounds SET total_undelivered_ml=total_undelivered_ml+1 WHERE id=(SELECT MIN(id) FROM daily_rounds)').run();
    assert.equal(result.changes,1);
    const report=runIntegrityChecks(db);
    const check=report.checks.find(item=>item.id==='IC-01');
    assert.equal(report.ok,false);
    assert.equal(check.passed,false);
    assert.equal(check.failingCount,1);
  } finally {
    db?.close();
    rmSync(directory,{recursive:true,force:true});
  }
});
