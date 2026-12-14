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
import { hashPassword } from '../../src/services/passwordService.js';
import { positiveId } from '../../src/utils/authValidation.js';

const password = 'Fixture-Secret-2026';

async function setup(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'dairytrack-security-'));
  const db = openDatabase(path.join(dir, 'test.db'));
  let server;
  t.after(async () => {
    try {
      if (server) {
        await new Promise((resolve, reject) =>
          server.close(error => (error ? reject(error) : resolve()))
        );
      }
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
  runMigrations(db, { backupDir: path.join(dir, 'backups'), allowTenantMigration: true });
  db.transaction(() => seedTenantDemo(db)).immediate();
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0').run(
    await hashPassword(password)
  );
  app.locals.db = db;
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(route, { method = 'GET', body, headers = {}, cookie } = {}) {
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
    return {
      status: response.status,
      data: raw ? JSON.parse(raw) : null,
      setCookie,
      cookie: setCookie?.split(';')[0] ?? null,
    };
  }

  return { db, call };
}

const expectError = (result, status, code) => {
  assert.equal(result.status, status);
  assert.equal(result.data.error.code, code);
};

const login = (call, role, username, secret = password) =>
  call(`/api/auth/${role}/login`, { method: 'POST', body: { username, password: secret } });

test('F26: positiveId rejects arrays, objects, booleans, and non-positive integers', () => {
  assert.equal(positiveId(1), 1);
  assert.equal(positiveId('42'), 42);
  for (const bad of [[1], ['1'], {}, true, false, null, undefined, 0, -1, 1.5, '01', ' 1 ', '1e2']) {
    assert.throws(() => positiveId(bad), error => error.code === 'VALIDATION_ERROR');
  }
});

test('F13: X-DairyTrack-Actor mismatch fails closed with 409 SESSION_ACTOR_MISMATCH and prevents cross-tab writes', async t => {
  const { db, call } = await setup(t);
  const ownerA = await login(call, 'owner', 'owner');
  const ownerB = await login(call, 'owner', 'b1-owner');
  assert.equal(ownerA.status, 200);
  assert.equal(ownerB.status, 200);
  const boothsBefore = db.prepare('SELECT COUNT(*) AS n FROM booths').get().n;

  // Owner A's stale tab submits with Owner B's cookie in the shared browser.
  const mismatch = await call('/api/workspace/booths', {
    method: 'POST',
    cookie: ownerB.cookie,
    headers: { 'X-DairyTrack-Actor': String(ownerA.data.user.id) },
    body: { name: 'Stale Tab Booth' },
  });
  expectError(mismatch, 409, 'SESSION_ACTOR_MISMATCH');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM booths').get().n, boothsBefore);

  // Forced / voluntary password change also rejects mismatched actor header.
  const pwMismatch = await call('/api/auth/change-password', {
    method: 'POST',
    cookie: ownerB.cookie,
    headers: { 'X-DairyTrack-Actor': String(ownerA.data.user.id) },
    body: { currentPassword: password, newPassword: 'New-Secret-2026' },
  });
  expectError(pwMismatch, 409, 'SESSION_ACTOR_MISMATCH');

  // Matching actor header succeeds cleanly.
  const ok = await call('/api/workspace/booths', {
    method: 'POST',
    cookie: ownerB.cookie,
    headers: { 'X-DairyTrack-Actor': String(ownerB.data.user.id) },
    body: { name: 'Valid B Booth' },
  });
  assert.equal(ok.status, 201);
  assert.equal(
    db.prepare('SELECT workspace_id FROM booths WHERE id = ?').get(ok.data.id).workspace_id,
    ownerB.data.user.workspaceId
  );

  // Unauthenticated request with X-DairyTrack-Actor still returns 401, not 409.
  expectError(
    await call('/api/workspace/booths', {
      method: 'POST',
      headers: { 'X-DairyTrack-Actor': '1' },
      body: { name: 'Unauth Booth' },
    }),
    401,
    'AUTH_REQUIRED'
  );
});

test('F26: foreign booth rename validates ownership (404) before body fields; array query IDs rejected', async t => {
  const { db, call } = await setup(t);
  const owner = await login(call, 'owner', 'owner');
  const ownBooth = db.prepare('SELECT id FROM booths WHERE workspace_id = ? LIMIT 1').get(owner.data.user.workspaceId).id;
  const foreignBooth = db.prepare('SELECT id FROM booths WHERE workspace_id <> ? LIMIT 1').get(owner.data.user.workspaceId).id;

  // Empty body on foreign booth must return 404 (not 400 masking foreign ID).
  expectError(
    await call(`/api/workspace/booths/${foreignBooth}`, {
      method: 'PATCH',
      cookie: owner.cookie,
      body: {},
    }),
    404,
    'NOT_FOUND'
  );

  // Empty body on own active booth returns 400 VALIDATION_ERROR.
  expectError(
    await call(`/api/workspace/booths/${ownBooth}`, {
      method: 'PATCH',
      cookie: owner.cookie,
      body: {},
    }),
    400,
    'VALIDATION_ERROR'
  );

  // Array parameter syntax (?territoryId[]=1) must fail validation instead of coercing to 1.
  expectError(
    await call(`/api/booths/${ownBooth}/customers?territoryId[]=1`, {
      cookie: owner.cookie,
    }),
    400,
    'VALIDATION_ERROR'
  );

  // Retired backup routes remain unmounted (404).
  for (const [method, route] of [
    ['POST', '/api/system/backups'],
    ['GET', '/api/system/backups'],
    ['GET', '/api/system/backups/manual.db/download'],
  ]) {
    expectError(await call(route, { method, cookie: owner.cookie }), 404, 'NOT_FOUND');
  }
});

test('Wrong-role login, shared throttle guidance without account enumeration, and inactive deliveryman booth revocation', async t => {
  const { db, call } = await setup(t);

  // Owner creds on lineman portal return generic 401 and count toward shared throttle.
  const wrongPortal = await login(call, 'lineman', 'owner');
  expectError(wrongPortal, 401, 'AUTH_INVALID_CREDENTIALS');
  assert.equal(wrongPortal.setCookie, null);

  // Exhaust 5 attempts across portals for unknown vs real user: throttle error must match identically.
  for (let i = 0; i < 4; i++) {
    expectError(await login(call, 'owner', 'owner', 'Wrong-Pass-' + i), 401, 'AUTH_INVALID_CREDENTIALS');
  }
  const lockedOwner = await login(call, 'owner', 'owner', 'Wrong-Pass-5');
  expectError(lockedOwner, 429, 'AUTH_THROTTLED');
  assert.equal(lockedOwner.data.error.details?.retryAfterSeconds, 300);

  for (let i = 0; i < 5; i++) {
    expectError(await login(call, 'owner', 'no-such-user', 'Wrong-Pass-' + i), 401, 'AUTH_INVALID_CREDENTIALS');
  }
  const throttledUnknown = await login(call, 'owner', 'no-such-user', 'Wrong-Pass-5');
  expectError(throttledUnknown, 429, 'AUTH_THROTTLED');
  assert.deepEqual(throttledUnknown.data, lockedOwner.data);

  // Inactive booth immediately invalidates deliveryman session and blocks re-login.
  const lineman = await login(call, 'lineman', 'lineman1');
  assert.equal(lineman.status, 200);
  db.prepare('UPDATE booths SET active = 0 WHERE id = ?').run(lineman.data.user.boothId);
  expectError(await call('/api/auth/me', { cookie: lineman.cookie }), 401, 'AUTH_SESSION_EXPIRED');
  expectError(await login(call, 'lineman', 'lineman1'), 403, 'AUTH_ACCOUNT_DISABLED');
});
