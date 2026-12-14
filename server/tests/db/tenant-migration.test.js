import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { openDatabase } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { runIntegrityChecks } from '../../src/db/integrity.js';
import { withTransaction } from '../../src/db/transaction.js';
import { seedDemo, seedTenantDemo } from '../../scripts/seed-demo.js';

const legacyScope = { workspaceName:'Demo Workspace A', boothName:'Booth 1' };
function temporary(t) {
  const dir = mkdtempSync(path.join(tmpdir(),'dairytrack-migration-'));
  const db = openDatabase(path.join(dir,'test.db'));
  t.after(() => { db.close(); rmSync(dir,{recursive:true,force:true}); });
  return {db,backupDir:path.join(dir,'backups')};
}
const versions = db => db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map(r=>r.version);
function snapshot(db) {
  const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('schema_migrations','sessions','workspaces','booths') ORDER BY name").all();
  return Object.fromEntries(tables.map(({name})=>{
    const cols=db.pragma(`table_info(${name})`).map(c=>c.name).filter(c=>!['workspace_id','booth_id'].includes(c));
    return [name,db.prepare(`SELECT ${cols.join(',')} FROM ${name} ORDER BY id`).all()];
  }));
}
function migrateLegacy(db, backupDir) {
  runMigrations(db,{targetVersion:2,backupDir});
  withTransaction(db,()=>seedDemo(db));
}
const migrate = (db,backupDir) => runMigrations(db,{targetVersion:3,backupDir,allowTenantMigration:true,legacyScope});

test('003 migrates 92 synthetic rounds with exact old column values, revokes sessions, verifies backup and is repeatable', t=>{
  const {db,backupDir}=temporary(t);
  migrateLegacy(db,backupDir);
  const before=snapshot(db);
  assert.equal(before.daily_rounds.length,92);
  assert.equal(before.customers.length,17);
  const owner=before.users.find(u=>u.role==='owner').id;
  db.prepare('INSERT INTO sessions VALUES (?,?,?,?,?,?)').run('fixture-session',owner,'{}','2027-01-01','2026-12-01','2026-12-01');
  // Preserve a high-water mark above current IDs as well as existing row IDs.
  db.exec("UPDATE sqlite_sequence SET seq=999 WHERE name='customers'");
  assert.throws(()=>runMigrations(db,{backupDir}),/offline maintenance/);
  assert.throws(()=>runMigrations(db,{backupDir,allowTenantMigration:true}),/explicit offline/);
  assert.deepEqual(versions(db),[1,2]);
  migrate(db,backupDir);
  assert.deepEqual(versions(db),[1,2,3]);
  assert.deepEqual(snapshot(db),before);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n,0);
  assert.equal(db.prepare("SELECT seq FROM sqlite_sequence WHERE name='customers'").get().seq,999);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE workspace_id=1 AND ((role='owner' AND booth_id IS NULL) OR (role='lineman' AND booth_id=1))").get().n,4);
  assert.equal(db.pragma('foreign_keys',{simple:true}),1);
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
  const report=runIntegrityChecks(db);
  assert.equal(report.checks.length,25);
  assert.equal(report.ok,true);
  const backupName=readdirSync(backupDir).find(n=>n.startsWith('pre-migration-3-'));
  assert.ok(backupName);
  const restored=new Database(path.join(backupDir,backupName),{readonly:true,fileMustExist:true});
  try { assert.deepEqual(versions(restored),[1,2]); assert.deepEqual(snapshot(restored),before); assert.equal(restored.pragma('integrity_check',{simple:true}),'ok'); } finally {restored.close();}
  migrate(db,backupDir);
  assert.deepEqual(snapshot(db),before);
});

test('003 fresh schema has no owner, booth or unowned preset; scoped synthetic fixture is valid',t=>{
  const {db,backupDir}=temporary(t);
  migrate(db,backupDir);
  for(const table of ['workspaces','booths','users','return_product_presets']) assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n,0);
  withTransaction(db,()=>seedTenantDemo(db));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM workspaces').get().n,2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM booths').get().n,4);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM territories WHERE name='North Street'").get().n,4);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM return_product_presets').get().n,10);
  assert.equal(runIntegrityChecks(db).ok,true);
  const a1=db.prepare("SELECT id,workspace_id,booth_id FROM territories WHERE name='North Street' ORDER BY id LIMIT 1").get();
  const a2=db.prepare("SELECT id,workspace_id,booth_id FROM territories WHERE name='North Street' AND workspace_id=? AND booth_id<>?").get(a1.workspace_id,a1.booth_id);
  const b1=db.prepare("SELECT id,workspace_id,booth_id FROM territories WHERE name='North Street' AND workspace_id<>? ORDER BY id LIMIT 1").get(a1.workspace_id);
  const lineman=db.prepare("SELECT id FROM users WHERE role='lineman' AND booth_id=? LIMIT 1").get(a1.booth_id).id;
  const date='2027-01-01', now='2026-12-14T00:00:00Z';
  const assign=db.prepare('INSERT INTO territory_assignments(workspace_id,booth_id,territory_id,lineman_user_id,effective_from,effective_to,created_at) VALUES(?,?,?,?,?,?,?)');
  assert.throws(()=>assign.run(a2.workspace_id,a2.booth_id,a2.id,lineman,date,date,now),/FOREIGN KEY/i);
  assert.throws(()=>assign.run(b1.workspace_id,b1.booth_id,b1.id,lineman,date,date,now),/FOREIGN KEY/i);
  assert.throws(()=>db.prepare('UPDATE daily_rounds SET booth_id=? WHERE booth_id=?').run(a2.booth_id,a1.booth_id),/Immutable ownership/);
  assert.throws(()=>db.prepare('INSERT INTO territories(workspace_id,booth_id,name,created_at,updated_at) VALUES(?,?,?,?,?)').run(a1.workspace_id,a1.booth_id,'north street',now,now),/UNIQUE/i);
  const aCustomer=db.prepare('SELECT id FROM customers WHERE workspace_id=? LIMIT 1').get(a1.workspace_id).id;
  assert.throws(()=>db.prepare('UPDATE customers SET territory_id=? WHERE id=?').run(b1.id,aCustomer),/FOREIGN KEY/i);
  const h=db.prepare('SELECT id FROM customer_quantity_history WHERE workspace_id=? LIMIT 1').get(a1.workspace_id).id;
  const preset=db.prepare('SELECT id FROM return_product_presets WHERE workspace_id=? LIMIT 1').get(b1.workspace_id).id;
  assert.throws(()=>db.prepare('INSERT INTO customer_quantity_packets(workspace_id,quantity_history_id,product_preset_id,product_name_snapshot,unit_volume_ml,quantity_count) VALUES(?,?,?,?,?,?)').run(a1.workspace_id,h,preset,'Foreign',500,1),/FOREIGN KEY/i);
  const roster=db.prepare('SELECT * FROM daily_round_customers WHERE workspace_id=? LIMIT 1').get(a1.workspace_id);
  const otherH=db.prepare('SELECT id FROM customer_quantity_history WHERE workspace_id=? AND customer_id<>? LIMIT 1').get(a1.workspace_id,roster.customer_id).id;
  assert.throws(()=>db.prepare('UPDATE daily_round_customers SET quantity_history_id=? WHERE id=?').run(otherH,roster.id),/FOREIGN KEY/i);
  // A permitted same-workspace move keeps the original identity and round scope.
  const oldRounds=db.prepare('SELECT * FROM daily_rounds WHERE booth_id=? ORDER BY id').all(a1.booth_id);
  const oldEntries=db.prepare('SELECT * FROM daily_customer_entries WHERE customer_id=? ORDER BY id').all(aCustomer);
  withTransaction(db,()=>{
    db.prepare('UPDATE customer_territory_history SET effective_to=? WHERE customer_id=? AND effective_to IS NULL').run('2026-12-06',aCustomer);
    db.prepare('INSERT INTO customer_territory_history(workspace_id,customer_id,territory_id,effective_from,created_at) VALUES(?,?,?,?,?)').run(a1.workspace_id,aCustomer,a2.id,'2026-12-07',now);
    db.prepare('UPDATE customers SET territory_id=? WHERE id=?').run(a2.id,aCustomer);
  });
  assert.deepEqual(db.prepare('SELECT * FROM daily_rounds WHERE booth_id=? ORDER BY id').all(a1.booth_id),oldRounds);
  assert.deepEqual(db.prepare('SELECT * FROM daily_customer_entries WHERE customer_id=? ORDER BY id').all(aCustomer),oldEntries);
  assert.equal(runIntegrityChecks(db).ok,true);
});

test('003 rollback restores legacy tables and FK mode when a post-copy actor check fails',t=>{
  const {db,backupDir}=temporary(t);
  migrateLegacy(db,backupDir);
  // Old integrity checks do not enforce owner-only review actor roles.
  db.exec('UPDATE daily_rounds SET reopened_by_user_id=lineman_user_id WHERE id=(SELECT MIN(id) FROM daily_rounds)');
  const before=snapshot(db);
  assert.throws(()=>migrate(db,backupDir),/IC-23/);
  assert.deepEqual(versions(db),[1,2]);
  assert.deepEqual(snapshot(db),before);
  assert.equal(db.pragma('foreign_keys',{simple:true}),1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='workspaces'").get().n,0);
});

test('003 rejects multiple owners and noncanonical unowned catalogue instead of guessing',t=>{
  const {db,backupDir}=temporary(t);
  runMigrations(db,{targetVersion:2,backupDir});
  db.exec("UPDATE return_product_presets SET sort_order=999 WHERE id=(SELECT MIN(id) FROM return_product_presets)");
  assert.throws(()=>migrate(db,backupDir),/Unowned catalogue/);
  db.exec("UPDATE return_product_presets SET sort_order=10 WHERE id=(SELECT MIN(id) FROM return_product_presets)");
  withTransaction(db,()=>seedDemo(db));
  db.exec("INSERT INTO users(username,display_name,password_hash,role,created_at,updated_at) VALUES('other-owner','Other Owner','placeholder','owner','2026-12-14','2026-12-14')");
  assert.throws(()=>migrate(db,backupDir),/exactly one verified owner/);
  assert.deepEqual(versions(db),[1,2]);
});
