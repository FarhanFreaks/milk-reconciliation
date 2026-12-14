import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import app from '../../src/app.js';
import { openDatabase } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { seedTenantDemo } from '../../scripts/seed-demo.js';
import { SessionService, COOKIE } from '../../src/services/sessionService.js';
import { UserRepository } from '../../src/repositories/userRepository.js';

test('Owner reporting and correction HTTP endpoints enforce tenant, booth and role boundaries', async t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'dairytrack-owner-api-'));
  const db = openDatabase(path.join(directory, 'test.db'));
  let server;
  t.after(async () => {
    try {
      if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    } finally {
      db.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });
  runMigrations(db, { backupDir: path.join(directory, 'backups'), allowTenantMigration: true });
  db.transaction(() => seedTenantDemo(db)).immediate();
  db.exec('UPDATE users SET must_change_password = 0');
  const users = new UserRepository(db);
  const owner = users.findForLogin('owner');
  const deliveryman = users.findForLogin('lineman1');
  const foreignOwner = db.prepare("SELECT id FROM users WHERE role = 'owner' AND workspace_id <> ?").get(owner.workspace_id);
  const otherBooth = db.prepare('SELECT id FROM booths WHERE workspace_id = ? AND id <> ?').get(owner.workspace_id, deliveryman.booth_id);
  const round = db.prepare("SELECT * FROM daily_rounds WHERE lineman_user_id = ? AND delivery_date = '2026-12-06'").get(deliveryman.id);
  const sessions = new SessionService(db);
  const cookieFor = userId => `${COOKIE}=${sessions.issue(users.findForSession(userId))}`;
  const ownerCookie = cookieFor(owner.id);
  const foreignCookie = cookieFor(foreignOwner.id);
  const deliverymanCookie = cookieFor(deliveryman.id);
  app.locals.db = db;
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const boothPath = `/api/booths/${deliveryman.booth_id}`;
  const dashboardPath = `${boothPath}/dashboard?date=2026-12-06&referenceMonth=2026-11`;
  const correctionPath = `${boothPath}/daily-rounds/${round.id}`;
  async function request(url, { method = 'GET', body, cookie = ownerCookie } = {}) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const contentType = response.headers.get('content-type') ?? '';
    return { status: response.status, body: contentType.includes('json') ? await response.json() : await response.text(), contentType };
  }
  function expectError(result, status, code) {
    assert.equal(result.status, status, JSON.stringify(result.body));
    assert.equal(result.body.error.code, code);
  }
  expectError(await request(dashboardPath, { cookie: null }), 401, 'AUTH_REQUIRED');
  expectError(await request(dashboardPath, { cookie: deliverymanCookie }), 403, 'FORBIDDEN_ROLE');
  expectError(await request(dashboardPath, { cookie: foreignCookie }), 404, 'NOT_FOUND');
  const dashboard = await request(dashboardPath);
  assert.equal(dashboard.status, 200, JSON.stringify(dashboard.body));
  assert.equal(dashboard.body.summary.allocatedMl, 14825);
  const report = await request(`${boothPath}/reports/absences?referenceMonth=2026-11`);
  assert.equal(report.status, 200);
  assert.deepEqual(Object.keys(report.body).sort(), ['collectionPeriod', 'referenceMonth', 'rows', 'warnings']);
  assert.deepEqual(Object.keys(report.body.rows[0]).sort(),
    ['absences', 'completeAbsenceDays', 'customerId', 'customerName', 'partialAbsenceMl', 'territoryName']);
  const csv = await request(`${boothPath}/reports/absences/export?referenceMonth=2026-11`);
  assert.equal(csv.status, 200);
  assert.match(csv.contentType, /text\/csv/);
  assert.match(csv.body, /fullAbsenceMl/);
  expectError(await request(`${boothPath}/reports/absences/export?referenceMonth=2026-11`, { cookie: foreignCookie }), 404, 'NOT_FOUND');
  const reopenBody = { rowVersion: round.row_version, confirm: true };
  expectError(await request(`${correctionPath}/reopen`, { method: 'POST', body: reopenBody, cookie: deliverymanCookie }), 403, 'FORBIDDEN_ROLE');
  expectError(await request(`/api/booths/${otherBooth.id}/daily-rounds/${round.id}/reopen`, { method: 'POST', body: reopenBody }), 404, 'NOT_FOUND');
  const reopened = await request(`${correctionPath}/reopen`, { method: 'POST', body: reopenBody });
  assert.equal(reopened.status, 200, JSON.stringify(reopened.body));
  assert.equal(reopened.body.round.status, 'reopened');
  assert.equal((await request(dashboardPath)).body.summary.allocatedMl, 6000);
  expectError(await request(`${correctionPath}/owner-correction`, { method: 'POST', body: reopenBody }), 409, 'VERSION_CONFLICT');
  const corrected = await request(`${correctionPath}/owner-correction`, { method: 'POST', body: { rowVersion: reopened.body.round.rowVersion, confirm: true } });
  assert.equal(corrected.status, 200, JSON.stringify(corrected.body));
  assert.equal(corrected.body.round.status, 'submitted');
  assert.equal(corrected.body.round.submittedByUserId, round.submitted_by_user_id);
  assert.equal((await request(dashboardPath)).body.summary.allocatedMl, 14825);
});
