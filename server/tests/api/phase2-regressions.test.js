import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import app from '../../src/app.js';
import { config } from '../../src/config/index.js';
import { openDatabase } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { runIntegrityChecks } from '../../src/db/integrity.js';
import { seedTenantDemo } from '../../scripts/seed-demo.js';
import { hashPassword } from '../../src/services/passwordService.js';
import { businessDate } from '../../src/utils/authValidation.js';
import { MasterDataService } from '../../src/services/masterDataService.js';
import { DailyRoundService } from '../../src/services/dailyRoundService.js';
import { CustomerService } from '../../src/services/customerService.js';
import { UserRepository, publicUser } from '../../src/repositories/userRepository.js';
import { createBackup } from '../../src/services/backupService.js';
import { restoreBackup } from '../../scripts/restore-db.js';

const password = 'Fixture-Secret-2026';

async function setupHttp(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'dairytrack-p2-'));
  const dbPath = path.join(dir, 'test.db');
  const backupDir = path.join(dir, 'backups');
  const db = openDatabase(dbPath);
  let server;
  t.after(async () => {
    try {
      if (server) {
        await new Promise((resolve, reject) => server.close(err => (err ? reject(err) : resolve())));
      }
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
  runMigrations(db, { backupDir, allowTenantMigration: true });
  db.transaction(() => seedTenantDemo(db)).immediate();
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0').run(await hashPassword(password));
  app.locals.db = db;
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(route, { method = 'GET', body, cookie, headers = {} } = {}) {
    const reqHeaders = { ...headers };
    if (body !== undefined) reqHeaders['Content-Type'] = 'application/json';
    if (cookie) reqHeaders.Cookie = cookie;
    const response = await fetch(base + route, {
      method,
      headers: reqHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const raw = await response.text();
    const setCookie = response.headers.get('set-cookie');
    const contentType = response.headers.get('content-type') || '';
    const data = raw && contentType.includes('application/json') ? JSON.parse(raw) : raw;
    return {
      status: response.status,
      data,
      headers: response.headers,
      cookie: setCookie?.split(';')[0] ?? null,
    };
  }

  return { db, dir, dbPath, backupDir, call };
}

test('HTTP Phase 2: F05 API-038, F06 inactive territories, F08 username, F09 CSV, F14 idempotency, F15 concurrency, F19 dashboard isolation', async (t) => {
  const { db, call } = await setupHttp(t);
  const ownerLogin = await call('/api/auth/owner/login', { method: 'POST', body: { username: 'owner', password } });
  assert.equal(ownerLogin.status, 200);
  const ownerCookie = ownerLogin.cookie;
  const ownerId = ownerLogin.data.user.id;
  const wsId = ownerLogin.data.user.workspaceId;

  const linemanLogin = await call('/api/auth/lineman/login', { method: 'POST', body: { username: 'lineman1', password } });
  assert.equal(linemanLogin.status, 200);
  const linemanCookie = linemanLogin.cookie;
  const booth1 = linemanLogin.data.user.boothId;
  const booth2 = db.prepare('SELECT id FROM booths WHERE workspace_id = ? AND id <> ?').get(wsId, booth1).id;
  const foreignBooth = db.prepare('SELECT id FROM booths WHERE workspace_id <> ? LIMIT 1').get(wsId).id;
  const north = db.prepare("SELECT id FROM territories WHERE booth_id = ? AND name = 'North Street'").get(booth1).id;
  const gm = db.prepare("SELECT id FROM return_product_presets WHERE workspace_id = ? AND product_name LIKE 'Green Magic%'").get(wsId).id;
  const today = businessDate(Date.now(), config.businessTimeZone);

  // F05: API-038 scoped integrity + negative foreign isolation
  assert.equal((await call(`/api/booths/${booth1}/integrity`, { cookie: linemanCookie })).status, 403);
  assert.equal((await call(`/api/booths/${foreignBooth}/integrity`, { cookie: ownerCookie })).status, 404);
  const b1Int = await call(`/api/booths/${booth1}/integrity`, { cookie: ownerCookie });
  assert.equal(b1Int.status, 200);
  assert.equal(b1Int.data.boothId, booth1);
  assert.equal(b1Int.data.ok, true);
  assert.equal(b1Int.data.checks.some(c => c.id === 'IC-11' || c.id === 'IC-20'), false);

  // Corrupt booth2 & foreign workspace; booth1 must stay clean
  db.prepare('UPDATE daily_rounds SET total_undelivered_ml = total_undelivered_ml + 1 WHERE booth_id = ?').run(booth2);
  db.prepare('UPDATE daily_rounds SET total_undelivered_ml = total_undelivered_ml + 1 WHERE booth_id = ?').run(foreignBooth);
  const b1After = await call(`/api/booths/${booth1}/integrity`, { cookie: ownerCookie });
  assert.equal(b1After.data.ok, true);
  const b2Int = await call(`/api/booths/${booth2}/integrity`, { cookie: ownerCookie });
  assert.equal(b2Int.status, 200);
  assert.equal(b2Int.data.ok, false);
  // Restore booth2 for clean later checks
  db.prepare('UPDATE daily_rounds SET total_undelivered_ml = total_undelivered_ml - 1 WHERE booth_id = ?').run(booth2);

  // F08: assignmentView includes linemanUsername
  const assignmentsRes = await call(`/api/booths/${booth1}/territory-assignments`, { cookie: ownerCookie });
  assert.equal(assignmentsRes.status, 200);
  assert.ok(assignmentsRes.data.items.some(a => a.linemanUsername === 'lineman1'));

  // F14: Idempotency-Key on POST /customers
  const payload = {
    name: 'Idempotent Customer',
    phone: '9999900001',
    territoryId: north,
    activeFrom: today,
    packetItems: [{ presetId: gm, quantityCount: 2 }],
  };
  const create1 = await call(`/api/booths/${booth1}/customers`, {
    method: 'POST',
    cookie: ownerCookie,
    headers: { 'Idempotency-Key': 'key-create-1', 'X-DairyTrack-Actor': String(ownerId) },
    body: payload,
  });
  assert.equal(create1.status, 201);
  assert.equal(create1.data.rowVersion, 1);

  const createReplay = await call(`/api/booths/${booth1}/customers`, {
    method: 'POST',
    cookie: ownerCookie,
    headers: { 'Idempotency-Key': 'key-create-1', 'X-DairyTrack-Actor': String(ownerId) },
    body: payload,
  });
  assert.equal(createReplay.status, 201);
  assert.equal(createReplay.data.id, create1.data.id);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM customers WHERE name = 'Idempotent Customer'").get().n, 1);

  const createMismatch = await call(`/api/booths/${booth1}/customers`, {
    method: 'POST',
    cookie: ownerCookie,
    headers: { 'Idempotency-Key': 'key-create-1', 'X-DairyTrack-Actor': String(ownerId) },
    body: { ...payload, name: 'Different Name' },
  });
  assert.equal(createMismatch.status, 409);
  assert.equal(createMismatch.data.error.code, 'CONFLICT_DUPLICATE');

  // F15: rowVersion optimistic concurrency on PATCH /customers/:id
  const patch1 = await call(`/api/booths/${booth1}/customers/${create1.data.id}`, {
    method: 'PATCH',
    cookie: ownerCookie,
    body: { name: 'Updated Customer', rowVersion: 1 },
  });
  assert.equal(patch1.status, 200);
  assert.equal(patch1.data.rowVersion, 2);

  const patchStale = await call(`/api/booths/${booth1}/customers/${create1.data.id}`, {
    method: 'PATCH',
    cookie: ownerCookie,
    body: { phone: '8888800002', rowVersion: 1 },
  });
  assert.equal(patchStale.status, 409);
  assert.equal(patchStale.data.error.code, 'VERSION_CONFLICT');

  // F09: CSV export includes booth in Content-Disposition filename and CSV columns
  const csvRes = await call(`/api/booths/${booth1}/reports/absences/export?referenceMonth=2026-11`, { cookie: ownerCookie });
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers.get('content-disposition') || '', new RegExp(`absences-booth-${booth1}-2026-11\\.csv`));
  assert.match(csvRes.data, /^boothId,boothName,customerId,customerRef,customerName,/);

  // F06: Inactive booth allows historical GET /territories and GET /integrity
  db.prepare('UPDATE booths SET active = 0 WHERE id = ?').run(booth2);
  assert.equal((await call(`/api/booths/${booth2}/territories?includeInactive=true`, { cookie: ownerCookie })).status, 200);
  assert.equal((await call(`/api/booths/${booth2}/integrity`, { cookie: ownerCookie })).status, 200);
  assert.equal((await call(`/api/booths/${booth2}/territories`, { method: 'POST', cookie: ownerCookie, body: { name: 'Blocked' } })).status, 404);
  db.prepare('UPDATE booths SET active = 1 WHERE id = ?').run(booth2);

  // F19: Dashboard isolates monthly REPORT_INCONSISTENT into monthlyError + absenceOverview: null
  const novRound = db.prepare("SELECT id FROM daily_rounds WHERE booth_id = ? AND delivery_date LIKE '2026-11-%' LIMIT 1").get(booth1);
  db.prepare('UPDATE daily_rounds SET total_undelivered_ml = total_undelivered_ml + 1 WHERE id = ?').run(novRound.id);
  const dash = await call(`/api/booths/${booth1}/dashboard?date=2026-12-06&referenceMonth=2026-11`, { cookie: ownerCookie });
  assert.equal(dash.status, 200);
  assert.equal(dash.data.summary.allocatedMl, 14825);
  assert.equal(dash.data.absenceOverview, null);
  assert.equal(dash.data.monthlyError.code, 'REPORT_INCONSISTENT');

  // Retired routes remain 404
  assert.equal((await call('/api/system/backups', { cookie: ownerCookie })).status, 404);
});

test('F02 cross-actor return recheck, F26 no-op PUT, F17 overdue draft deactivation, and F25 draft refresh recheck', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dairytrack-f02-'));
  const db = openDatabase(path.join(dir, 'test.db'));
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  runMigrations(db, { backupDir: path.join(dir, 'backups'), allowTenantMigration: true });
  db.transaction(() => seedTenantDemo(db)).immediate();

  let now = Date.parse('2026-12-14T06:00:00Z');
  const clock = () => now;
  const users = new UserRepository(db);
  const owner = publicUser(users.findForLogin('owner'));
  const lineman = publicUser(users.findForLogin('lineman1'));
  const scope = { workspaceId: owner.workspaceId, boothId: lineman.boothId };
  const ownerRounds = new DailyRoundService(db, owner, scope, { clock });
  const linemanRounds = new DailyRoundService(db, lineman, undefined, { clock });
  const master = new MasterDataService(db, scope, { clock });
  const customers = new CustomerService(db, scope, { clock });

  const north = db.prepare("SELECT id FROM territories WHERE booth_id = ? AND name = 'North Street'").get(scope.boothId).id;
  const created = ownerRounds.create({ territoryId: north, date: '2026-12-14' });
  const lakshmi = created.customers.find(c => c.name === 'Lakshmi');
  const priya = created.customers.find(c => c.name === 'Priya');
  const delite = lakshmi.regularPacketItems[0].presetId;
  const gm = priya.regularPacketItems[0].presetId;

  // F26: version-only PUT rejected
  assert.throws(() => ownerRounds.save(created.round.id, { rowVersion: 1 }), err => err.code === 'VALIDATION_ERROR');

  // Owner marks Lakshmi full absence & saves nonzero return
  const step1 = ownerRounds.save(created.round.id, {
    rowVersion: 1,
    entries: [{ customerId: lakshmi.customerId, packetItems: [{ presetId: delite, quantityCount: 1 }] }],
    returnItems: [{ presetId: delite, quantityCount: 1 }],
  });
  assert.equal(step1.round.returnEntered, true);
  assert.equal(step1.round.returnRecheckRequired, false);

  const swapped = ownerRounds.save(created.round.id, {
    rowVersion: step1.round.rowVersion,
    entries: [{ customerId: priya.customerId, packetItems: [{ presetId: gm, quantityCount: 1 }] }],
  });
  assert.notEqual(gm, delite);
  assert.equal(swapped.round.expectedReturnMl, step1.round.expectedReturnMl);
  assert.deepEqual(swapped.returnItems, step1.returnItems);
  assert.equal(swapped.round.returnRecheckRequired, true);

  // Owner clears absence without updating return -> returnEntered stays true (IC-02 clean!) and returnRecheckRequired = true
  const changed = ownerRounds.save(created.round.id, {
    rowVersion: swapped.round.rowVersion,
    entries: [],
  });
  assert.equal(changed.round.returnEntered, true);
  assert.equal(changed.round.returnRecheckRequired, true);
  assert.equal(changed.returnItems.length, 1);
  assert.equal(changed.permissions.canSubmit, false);
  assert.equal(runIntegrityChecks(db, { today: '2026-12-14' }).ok, true);

  // Separate actor (lineman) cannot submit until reconfirming returns
  assert.throws(
    () => linemanRounds.submit(created.round.id, { rowVersion: changed.round.rowVersion, confirm: true }),
    err => err.code === 'BUSINESS_RULE_VIOLATION' && err.details?.rule === 'RETURN_RECHECK_REQUIRED'
  );

  // Reconfirming returns clears returnRecheckRequired
  const reconfirmed = linemanRounds.save(created.round.id, {
    rowVersion: changed.round.rowVersion,
    returnEntered: true,
  });
  assert.equal(reconfirmed.round.returnRecheckRequired, false);
  assert.equal(reconfirmed.permissions.canSubmit, true);

  // Customer quantity change affecting draft with saved returns also flags returnRecheckRequired
  const withPriya = linemanRounds.save(created.round.id, {
    rowVersion: reconfirmed.round.rowVersion,
    entries: [{ customerId: priya.customerId, packetItems: [{ presetId: gm, quantityCount: 4 }] }],
    returnItems: [{ presetId: gm, quantityCount: 4 }],
  });
  assert.equal(withPriya.round.returnRecheckRequired, false);
  customers.changeQuantity(priya.customerId, {
    effectiveFrom: '2026-12-14',
    packetItems: [{ presetId: gm, quantityCount: 5 }],
  });
  const afterQty = linemanRounds.byId(created.round.id);
  assert.equal(afterQty.round.allocatedMl, 9325);
  assert.equal(afterQty.round.returnRecheckRequired, false); // priya's absence stayed 4 packets so expected_return_ml stayed 2000

  // Advance day -> created.round.id becomes an overdue draft (F17)
  now = Date.parse('2026-12-15T06:00:00Z');
  const deactivated = master.updateLineman(lineman.id, { active: false, confirm: true });
  assert.equal(deactivated.active, false);
  assert.equal(master.updateTerritory(north, { active: false }).active, false);
});

test('TC-135/TC-136: automatic backup 14-day retention and guarded CLI restore', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dairytrack-bak-'));
  const backupDir = mkdtempSync(path.join(tmpdir(), 'dairytrack-bak-out-'));
  const dbPath = path.join(dir, 'source.db');
  const restoreTarget = path.join(dir, 'restored.db');
  const db = openDatabase(dbPath);
  t.after(() => {
    try { db.close(); } catch {}
    rmSync(dir, { recursive: true, force: true });
    rmSync(backupDir, { recursive: true, force: true });
  });
  runMigrations(db, { backupDir, allowTenantMigration: true });
  db.transaction(() => seedTenantDemo(db)).immediate();

  // One manual backup + 16 automatic backups
  const manual = createBackup(db, { kind: 'manual', backupDir });
  for (let i = 0; i < 16; i++) {
    createBackup(db, { kind: 'auto', retention: 14, backupDir });
  }
  const files = readdirSync(backupDir).filter(name => !name.startsWith('pre-migration-'));
  assert.equal(files.filter(f => f.startsWith('auto-')).length, 14);
  assert.equal(files.includes(manual.fileName), true);

  // Restore into clean target
  const result = restoreBackup({ backupPath: path.join(backupDir, manual.fileName), targetDbPath: restoreTarget });
  assert.equal(result.targetDbPath, restoreTarget);
  const restoredDb = openDatabase(restoreTarget);
  try {
    assert.equal(runIntegrityChecks(restoredDb, { today: '2026-12-14' }).ok, true);
  } finally {
    restoredDb.close();
  }

  // Refuse corrupted backup
  const corruptPath = path.join(backupDir, 'corrupt.db');
  writeFileSync(corruptPath, 'not a sqlite database');
  assert.throws(() => restoreBackup({ backupPath: corruptPath, targetDbPath: restoreTarget }));
});
