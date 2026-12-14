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
import { runIntegrityChecks } from '../../src/db/integrity.js';
import { seedTenantDemo } from '../../scripts/seed-demo.js';
import { SessionService, COOKIE } from '../../src/services/sessionService.js';
import { UserRepository } from '../../src/repositories/userRepository.js';
import { businessDate } from '../../src/utils/authValidation.js';

test('Round HTTP variants enforce roles, booth scope, versioning and explicit submission', async t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'dairytrack-round-api-'));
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
  const other = db.prepare("SELECT * FROM users WHERE username = 'lineman2'").get();
  const foreignBooth = db.prepare('SELECT id FROM booths WHERE workspace_id <> ? LIMIT 1').get(owner.workspace_id);
  const otherBooth = db.prepare('SELECT id FROM booths WHERE workspace_id = ? AND id <> ? LIMIT 1').get(owner.workspace_id, lineman.booth_id);
  const timestamp = new Date().toISOString();
  const date = businessDate(Date.now(), config.businessTimeZone);

  // A separate empty territory and dedicated deliveryman make this independent of fixture dates.
  const territoryId = Number(db.prepare(`INSERT INTO territories (workspace_id, booth_id, name, created_at, updated_at)
    VALUES (?, ?, 'Round HTTP Test', ?, ?)`)
    .run(owner.workspace_id, lineman.booth_id, timestamp, timestamp).lastInsertRowid);
  const deliverymanId = Number(db.prepare(`INSERT INTO users (workspace_id, booth_id, username, display_name,
    role, password_hash, created_at, updated_at) VALUES (?, ?, 'round_http', 'Round Tester', 'lineman', 'disabled', ?, ?)`)
    .run(owner.workspace_id, lineman.booth_id, timestamp, timestamp).lastInsertRowid);
  db.prepare(`INSERT INTO territory_assignments (workspace_id, booth_id, territory_id, lineman_user_id, effective_from, created_at)
    VALUES (?, ?, ?, ?, ?, ?)`).run(owner.workspace_id, lineman.booth_id, territoryId, deliverymanId, date, timestamp);
  db.exec('UPDATE users SET must_change_password = 0');
  const sessions = new SessionService(db);
  const users = new UserRepository(db);
  const cookieFor = userId => `${COOKIE}=${sessions.issue(users.findForSession(userId))}`;
  const ownerCookie = cookieFor(owner.id);
  const linemanCookie = cookieFor(deliverymanId);
  const otherCookie = cookieFor(other.id);
  app.locals.db = db;
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const ownerPath = `/api/booths/${lineman.booth_id}/daily-rounds`;
  const linemanPath = '/api/daily-rounds';
  const query = `?territoryId=${territoryId}&date=${date}`;
  async function request(url, { method = 'GET', body, cookie = ownerCookie } = {}) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }
  function expectError(result, status, code) {
    assert.equal(result.status, status, JSON.stringify(result.body));
    assert.equal(result.body.error.code, code);
  }
  expectError(await request(ownerPath + query, { cookie: null }), 401, 'AUTH_REQUIRED');
  expectError(await request(linemanPath + query), 403, 'FORBIDDEN_ROLE');
  expectError(await request(ownerPath + query, { cookie: linemanCookie }), 403, 'FORBIDDEN_ROLE');
  expectError(await request(`/api/booths/${foreignBooth.id}/daily-rounds${query}`), 404, 'NOT_FOUND');
  expectError(await request(linemanPath + query, { cookie: otherCookie }), 403, 'FORBIDDEN_TERRITORY');
  const home = await request('/api/lineman/territories', { cookie: linemanCookie });
  assert.equal(home.body.items[0].territoryId, territoryId);
  const preview = await request(linemanPath + query, { cookie: linemanCookie });
  assert.equal(preview.body.state, 'not_started');
  const created = await request(ownerPath, { method: 'POST', body: { territoryId, date } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const roundId = created.body.round.id;
  const version = created.body.round.rowVersion;
  expectError(await request(`/api/booths/${otherBooth.id}/daily-rounds/${roundId}`), 404, 'NOT_FOUND');
  expectError(await request(`${linemanPath}/${roundId}/submit`, { cookie: linemanCookie, method: 'POST', body: { rowVersion: version, confirm: true } }), 422, 'BUSINESS_RULE_VIOLATION');
  const saved = await request(`${linemanPath}/${roundId}`, { cookie: linemanCookie, method: 'PUT', body: { rowVersion: version, returnEntered: true, returnItems: [] } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.round.actualReturnMl, 0);
  expectError(await request(`${ownerPath}/${roundId}`, { method: 'PUT', body: { rowVersion: version, entries: [] } }), 409, 'VERSION_CONFLICT');
  const submitted = await request(`${ownerPath}/${roundId}/submit`, { method: 'POST', body: { rowVersion: saved.body.round.rowVersion, confirm: true } });
  assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
  assert.equal(submitted.body.round.submittedByOwner, true);
  assert.equal(submitted.body.round.linemanUserId, deliverymanId);
  const history = await request('/api/lineman/rounds', { cookie: linemanCookie });
  assert.ok(history.body.items.some(round => round.roundId === roundId));
  assert.equal(runIntegrityChecks(db).ok, true);
});
