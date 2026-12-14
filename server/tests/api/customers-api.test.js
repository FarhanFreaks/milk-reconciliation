import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import app from '../../src/app.js';
import { config } from '../../src/config/index.js';
import { openDatabase } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { seedTenantDemo } from '../../scripts/seed-demo.js';
import { SessionService, COOKIE } from '../../src/services/sessionService.js';
import { UserRepository } from '../../src/repositories/userRepository.js';
import { businessDate } from '../../src/utils/authValidation.js';
import { runIntegrityChecks } from '../../src/db/integrity.js';

test('Customer HTTP routes enforce owner, current booth and workspace access', async t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'dairytrack-customer-api-'));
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
  const owner = db.prepare("SELECT * FROM users WHERE username = 'owner'").get();
  const lineman = db.prepare("SELECT * FROM users WHERE username = 'lineman1'").get();
  const otherBooth = db.prepare('SELECT * FROM booths WHERE workspace_id = ? AND id <> ?').get(owner.workspace_id, lineman.booth_id);
  const foreignBooth = db.prepare('SELECT * FROM booths WHERE workspace_id <> ? LIMIT 1').get(owner.workspace_id);
  // Use an empty territory so this HTTP test is independent of the fixed demo dates.
  const timestamp = new Date().toISOString();
  const territoryId = Number(db.prepare(`
    INSERT INTO territories (workspace_id, booth_id, name, created_at, updated_at)
    VALUES (?, ?, 'HTTP Test Territory', ?, ?)
  `).run(owner.workspace_id, lineman.booth_id, timestamp, timestamp).lastInsertRowid);
  const foreignTerritory = db.prepare('SELECT * FROM territories WHERE booth_id = ? LIMIT 1').get(foreignBooth.id);
  const preset = db.prepare('SELECT * FROM return_product_presets WHERE workspace_id = ? LIMIT 1').get(owner.workspace_id);
  db.exec('UPDATE users SET must_change_password = 0');
  const sessions = new SessionService(db);
  const users = new UserRepository(db);
  const cookieFor = user => `${COOKIE}=${sessions.issue(users.findForSession(user.id))}`;
  const ownerCookie = cookieFor(owner);
  const linemanCookie = cookieFor(lineman);
  app.locals.db = db;
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const route = `/api/booths/${lineman.booth_id}/customers`;
  async function request(url, { method = 'GET', body, cookie = ownerCookie } = {}) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }
  function expectError(result, status, code) {
    assert.equal(result.status, status);
    assert.equal(result.body.error.code, code);
  }
  expectError(await request(route, { cookie: null }), 401, 'AUTH_REQUIRED');
  expectError(await request(route, { cookie: linemanCookie }), 403, 'FORBIDDEN_ROLE');
  expectError(await request(`/api/booths/${foreignBooth.id}/customers`), 404, 'NOT_FOUND');
  const date = businessDate(Date.now(), config.businessTimeZone);
  const registration = { name: 'HTTP Customer', territoryId, activeFrom: date,
    packetItems: [{ presetId: preset.id, quantityCount: 1 }] };
  const created = await request(route, { method: 'POST', body: registration });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const customerId = created.body.id;
  const search = await request(`${route}?search=CUS-${String(customerId).padStart(4, '0')}`);
  assert.equal(search.body.items[0].id, customerId);
  assert.equal((await request(`${route}/${customerId}/quantity-history`)).body.items.length, 1);
  assert.equal((await request(`${route}/${customerId}/history`)).body.servicePeriods.length, 1);
  expectError(await request(`/api/booths/${otherBooth.id}/customers/${customerId}/history`), 404, 'NOT_FOUND');
  expectError(await request(`${route}/${customerId}/transfer`, { method: 'POST', body: {
    toTerritoryId: foreignTerritory.id, effectiveFrom: date, confirm: true } }), 404, 'NOT_FOUND');
  expectError(await request(route, { method: 'POST', body: { ...registration, quantityMl: 500 } }), 400, 'VALIDATION_ERROR');
  const updated = await request(`${route}/${customerId}`, { method: 'PATCH', body: { name: 'HTTP Renamed' } });
  assert.equal(updated.body.name, 'HTTP Renamed');
  const deactivated = await request(`${route}/${customerId}/deactivate`, { method: 'POST', body: { lastDeliveryDate: date, confirm: true } });
  assert.equal(deactivated.body.active, true); // Last delivery date is inclusive.
  assert.equal(runIntegrityChecks(db).ok, true);
});
