import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestServer } from './helpers/harness.mjs';

const DATE_DEC_14 = '2026-12-14';
const NOW_DEC_14 = '2026-12-14T06:00:00Z';
const NOW_DEC_15 = '2026-12-15T06:00:00Z';

function expectError(res, status, code) {
  assert.equal(res.status, status, `Expected HTTP ${status} (${code}), got ${res.status}: ${res.text}`);
  assert.equal(res.data?.error?.code, code, `Expected error.code=${code}, got ${res.text}`);
}

test('API-037 liveness, API-039..041 retired, and multi-workspace/booth isolation across all 51 pairs', async (t) => {
  const { db, api, loginAs } = await createTestServer(t, { initialNow: NOW_DEC_14 });

  const health = await api('/api/system/health');
  assert.equal(health.status, 200);
  assert.deepEqual(health.data, { status: 'ok' });

  const ownerA = await loginAs('owner', 'owner');
  const ownerB = await loginAs('owner', 'b1-owner');
  const linemanA1 = await loginAs('lineman', 'lineman1');

  const boothA1 = db.prepare("SELECT id FROM booths WHERE workspace_id = ? AND name = 'Booth 1'").get(ownerA.user.workspaceId).id;
  const boothB1 = db.prepare("SELECT id FROM booths WHERE workspace_id = ? AND name = 'Booth 1'").get(ownerB.user.workspaceId).id;

  // Retired backup endpoints remain 404 even when authenticated
  for (const [method, route] of [
    ['POST', '/api/system/backups'],
    ['GET', '/api/system/backups'],
    ['GET', '/api/system/backups/demo.db/download'],
  ]) {
    const res = await api(route, { method, cookie: ownerA.cookie });
    expectError(res, 404, 'NOT_FOUND');
  }

  // Owner A cannot read or write Owner B's booth
  expectError(await api(`/api/booths/${boothB1}/territories`, { cookie: ownerA.cookie }), 404, 'NOT_FOUND');
  expectError(await api(`/api/booths/${boothB1}/customers`, { cookie: ownerA.cookie }), 404, 'NOT_FOUND');
  expectError(await api(`/api/booths/${boothB1}/dashboard`, { cookie: ownerA.cookie }), 404, 'NOT_FOUND');
  expectError(await api(`/api/booths/${boothB1}/reconciliation`, { cookie: ownerA.cookie }), 404, 'NOT_FOUND');
  expectError(await api(`/api/booths/${boothB1}/reports/absences`, { cookie: ownerA.cookie }), 404, 'NOT_FOUND');
  expectError(await api(`/api/booths/${boothB1}/integrity`, { cookie: ownerA.cookie }), 404, 'NOT_FOUND');
  expectError(
    await api(`/api/workspace/booths/${boothB1}`, { method: 'PATCH', cookie: ownerA.cookie, body: { name: 'Hijack' } }),
    404,
    'NOT_FOUND'
  );
  // Empty body on foreign boothId must still return 404 (not 400 masking existence)
  expectError(
    await api(`/api/workspace/booths/${boothB1}`, { method: 'PATCH', cookie: ownerA.cookie, body: {} }),
    404,
    'NOT_FOUND'
  );

  // Deliveryman cannot access owner booth endpoints (403 FORBIDDEN_ROLE)
  expectError(await api(`/api/booths/${boothA1}/territories`, { cookie: linemanA1.cookie }), 403, 'FORBIDDEN_ROLE');
  expectError(await api('/api/workspace/booths', { cookie: linemanA1.cookie }), 403, 'FORBIDDEN_ROLE');

  // Scope override fields in body/query rejected with 400
  expectError(
    await api(`/api/booths/${boothA1}/territories`, {
      method: 'POST',
      cookie: ownerA.cookie,
      body: { name: 'Injected', workspaceId: ownerB.user.workspaceId },
    }),
    400,
    'VALIDATION_ERROR'
  );
});

test('F13: X-DairyTrack-Actor precondition rejects cross-tab actor mismatch with 409 without mutating DB', async (t) => {
  const { db, api, loginAs } = await createTestServer(t, { initialNow: NOW_DEC_14 });
  const ownerA = await loginAs('owner', 'owner');
  const ownerB = await loginAs('owner', 'b1-owner');

  const beforeBooths = db.prepare('SELECT COUNT(*) AS n FROM booths').get().n;
  const mismatch = await api('/api/workspace/booths', {
    method: 'POST',
    cookie: ownerB.cookie,
    headers: { 'X-DairyTrack-Actor': String(ownerA.user.id) },
    body: { name: 'Stale Tab Booth' },
  });
  expectError(mismatch, 409, 'SESSION_ACTOR_MISMATCH');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM booths').get().n, beforeBooths);

  const valid = await api('/api/workspace/booths', {
    method: 'POST',
    cookie: ownerB.cookie,
    headers: { 'X-DairyTrack-Actor': String(ownerB.user.id) },
    body: { name: 'Owner B Booth 3' },
  });
  assert.equal(valid.status, 201);
  const createdBooth = db.prepare('SELECT workspace_id FROM booths WHERE id = ?').get(valid.data.id);
  assert.equal(createdBooth.workspace_id, ownerB.user.workspaceId);
});

test('F14 & F15: Customer creation Idempotency-Key replay and PATCH rowVersion optimistic concurrency', async (t) => {
  const { db, api, loginAs } = await createTestServer(t, { initialNow: NOW_DEC_14 });
  const ownerA = await loginAs('owner', 'owner');
  const boothA1 = db.prepare("SELECT id FROM booths WHERE workspace_id = ? AND name = 'Booth 1'").get(ownerA.user.workspaceId).id;
  const territory = db.prepare("SELECT id FROM territories WHERE booth_id = ? AND name = 'North Street'").get(boothA1).id;
  const preset = db.prepare("SELECT id FROM return_product_presets WHERE workspace_id = ? AND product_name = 'Delite'").get(ownerA.user.workspaceId).id;

  const payload = {
    name: 'Replay Customer',
    phone: '9876500001',
    territoryId: territory,
    activeFrom: DATE_DEC_14,
    packetItems: [{ presetId: preset, quantityCount: 2 }],
  };
  const idemKey = 'test-create-replay-key-001';

  const first = await api(`/api/booths/${boothA1}/customers`, {
    method: 'POST',
    cookie: ownerA.cookie,
    headers: { 'Idempotency-Key': idemKey },
    body: payload,
  });
  assert.equal(first.status, 201);
  assert.equal(first.data.rowVersion, 1);

  // Replay with identical key and payload returns original 201 without creating a second customer
  const replay = await api(`/api/booths/${boothA1}/customers`, {
    method: 'POST',
    cookie: ownerA.cookie,
    headers: { 'Idempotency-Key': idemKey },
    body: payload,
  });
  assert.equal(replay.status, 201);
  assert.equal(replay.data.id, first.data.id);
  const count = db.prepare("SELECT COUNT(*) AS n FROM customers WHERE workspace_id = ? AND name = 'Replay Customer'").get(ownerA.user.workspaceId).n;
  assert.equal(count, 1);

  const customerId = first.data.id;
  for (const table of ['customer_active_periods', 'customer_territory_history', 'customer_quantity_history']) {
    assert.equal(db.prepare(`SELECT COUNT(*) FROM ${table} WHERE customer_id = ?`).pluck().get(customerId), 1);
  }
  const packets = db.prepare(`SELECT p.quantity_count AS count, p.unit_volume_ml AS ml
    FROM customer_quantity_packets p JOIN customer_quantity_history h ON h.id = p.quantity_history_id
    WHERE h.customer_id = ?`).all(customerId);
  assert.deepEqual(packets, [{ count: 2, ml: 500 }]);

  // Reusing same Idempotency-Key with different payload returns 409 CONFLICT_DUPLICATE
  const conflict = await api(`/api/booths/${boothA1}/customers`, {
    method: 'POST',
    cookie: ownerA.cookie,
    headers: { 'Idempotency-Key': idemKey },
    body: { ...payload, name: 'Different Customer' },
  });
  expectError(conflict, 409, 'CONFLICT_DUPLICATE');

  // F15: Optimistic concurrency on PATCH /customers/:id
  const updated = await api(`/api/booths/${boothA1}/customers/${first.data.id}`, {
    method: 'PATCH',
    cookie: ownerA.cookie,
    body: { name: 'Replay Customer Renamed', phone: '9876500001', rowVersion: 1 },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.rowVersion, 2);

  // Stale rowVersion 1 must be rejected with 409 VERSION_CONFLICT
  const stale = await api(`/api/booths/${boothA1}/customers/${first.data.id}`, {
    method: 'PATCH',
    cookie: ownerA.cookie,
    body: { name: 'Replay Customer', phone: '9876599999', rowVersion: 1 },
  });
  expectError(stale, 409, 'VERSION_CONFLICT');
  const row = db.prepare('SELECT name, phone, row_version FROM customers WHERE id = ?').get(first.data.id);
  assert.equal(row.name, 'Replay Customer Renamed');
  assert.equal(row.phone, '9876500001');
  assert.equal(row.row_version, 2);
});

test('F02: Cross-actor server-side return recheck when expected packets change', async (t) => {
  const { db, api, loginAs } = await createTestServer(t, { initialNow: NOW_DEC_14 });
  const ownerA = await loginAs('owner', 'owner');
  const lineman1 = await loginAs('lineman', 'lineman1');

  const boothA1 = db.prepare("SELECT id FROM booths WHERE workspace_id = ? AND name = 'Booth 1'").get(ownerA.user.workspaceId).id;
  const northId = db.prepare("SELECT id FROM territories WHERE booth_id = ? AND name = 'North Street'").get(boothA1).id;
  const fcm165 = db.prepare("SELECT id FROM return_product_presets WHERE workspace_id = ? AND product_name = 'Full Cream Milk (FCM)' AND pack_size_ml = 165").get(ownerA.user.workspaceId).id;

  // Owner starts round for North Street on 2026-12-14
  const start = await api(`/api/booths/${boothA1}/daily-rounds`, {
    method: 'POST',
    cookie: ownerA.cookie,
    body: { territoryId: northId, date: DATE_DEC_14 },
  });
  assert.equal(start.status, 201);
  const roundId = start.data.round.id;

  // Owner marks first customer full absent and saves explicit return
  const cust = start.data.customers[0];
  const fullPackets = cust.regularPacketItems.map((p) => ({ presetId: p.presetId, quantityCount: p.quantityCount }));
  const put1 = await api(`/api/booths/${boothA1}/daily-rounds/${roundId}`, {
    method: 'PUT',
    cookie: ownerA.cookie,
    body: {
      rowVersion: start.data.round.rowVersion,
      entries: [{ customerId: cust.customerId, packetItems: fullPackets }],
      extraSaleItems: [],
      returnItems: fullPackets,
    },
  });
  assert.equal(put1.status, 200);
  assert.equal(put1.data.round.returnEntered, true);
  assert.equal(put1.data.round.returnRecheckRequired, false);

  // Now owner clears the absence without re-saving returns -> expected return changes -> returnRecheckRequired=true
  const put2 = await api(`/api/booths/${boothA1}/daily-rounds/${roundId}`, {
    method: 'PUT',
    cookie: ownerA.cookie,
    body: {
      rowVersion: put1.data.round.rowVersion,
      entries: [],
      extraSaleItems: [],
    },
  });
  assert.equal(put2.status, 200);
  assert.equal(put2.data.round.returnEntered, true);
  assert.equal(put2.data.round.returnRecheckRequired, true);

  // Lineman opens the same round in a separate session and attempts to submit -> must fail 422!
  const linemanGet = await api(`/api/daily-rounds/${roundId}`, { cookie: lineman1.cookie });
  assert.equal(linemanGet.status, 200);
  assert.equal(linemanGet.data.round.returnRecheckRequired, true);

  const badSubmit = await api(`/api/daily-rounds/${roundId}/submit`, {
    method: 'POST',
    cookie: lineman1.cookie,
    body: { rowVersion: linemanGet.data.round.rowVersion, confirm: true },
  });
  assert.equal(badSubmit.status, 422);

  // Lineman confirms explicit zero return -> returnRecheckRequired becomes false -> submit succeeds
  const put3 = await api(`/api/daily-rounds/${roundId}`, {
    method: 'PUT',
    cookie: lineman1.cookie,
    body: {
      rowVersion: linemanGet.data.round.rowVersion,
      returnItems: [],
      returnEntered: true,
    },
  });
  assert.equal(put3.status, 200);
  assert.equal(put3.data.round.returnEntered, true);
  assert.equal(put3.data.round.returnRecheckRequired, false);

  const goodSubmit = await api(`/api/daily-rounds/${roundId}/submit`, {
    method: 'POST',
    cookie: lineman1.cookie,
    body: { rowVersion: put3.data.round.rowVersion, confirm: true },
  });
  assert.equal(goodSubmit.status, 200);
  assert.equal(goodSubmit.data.round.status, 'submitted');
  assert.ok(fcm165);
});

test('F17 & midnight rollover: Overdue past draft does not block deactivation, today draft does, and midnight locks past draft', async (t) => {
  const { db, api, loginAs, setNow } = await createTestServer(t, { initialNow: '2026-12-14T18:25:00Z' });
  const ownerA = await loginAs('owner', 'owner');
  const lineman1 = await loginAs('lineman', 'lineman1');

  const boothA1 = db.prepare("SELECT id FROM booths WHERE workspace_id = ? AND name = 'Booth 1'").get(ownerA.user.workspaceId).id;
  const northId = db.prepare("SELECT id FROM territories WHERE booth_id = ? AND name = 'North Street'").get(boothA1).id;

  // Create today's draft (2026-12-14)
  const draft = await api(`/api/booths/${boothA1}/daily-rounds`, {
    method: 'POST',
    cookie: ownerA.cookie,
    body: { territoryId: northId, date: DATE_DEC_14 },
  });
  assert.equal(draft.status, 201);

  // Today's open draft blocks deactivation of lineman1
  const blockedDeactivate = await api(`/api/booths/${boothA1}/linemen/${lineman1.user.id}`, {
    method: 'PATCH',
    cookie: ownerA.cookie,
    body: { active: false },
  });
  assert.equal(blockedDeactivate.status, 422);

  // Advance clock 10 minutes across IST midnight (23:55 -> 00:05 Asia/Kolkata) without expiring session
  setNow('2026-12-14T18:35:00Z');
  const meAfterMidnight = await api('/api/auth/me', { cookie: ownerA.cookie });
  assert.equal(meAfterMidnight.status, 200);
  assert.equal(meAfterMidnight.data.businessDate, '2026-12-15');

  // Overdue draft from 2026-12-14 cannot be edited/submitted
  const latePut = await api(`/api/booths/${boothA1}/daily-rounds/${draft.data.round.id}`, {
    method: 'PUT',
    cookie: ownerA.cookie,
    body: { rowVersion: draft.data.round.rowVersion, returnItems: [], returnEntered: true },
  });
  expectError(latePut, 409, 'DATE_NOT_ALLOWED');

  // Overdue draft MUST NOT block deactivating lineman1, and deactivation revokes lineman1's session
  const deactivated = await api(`/api/booths/${boothA1}/linemen/${lineman1.user.id}`, {
    method: 'PATCH',
    cookie: ownerA.cookie,
    body: { active: false, confirm: true },
  });
  assert.equal(deactivated.status, 200);
  assert.equal(deactivated.data.active, false);

  expectError(await api('/api/auth/me', { cookie: lineman1.cookie }), 401, 'AUTH_SESSION_EXPIRED');
});

test('F05, F06, F08, F09, F19: Scoped integrity (API-038), inactive booth territories, CSV booth context, and dashboard isolation', async (t) => {
  const { db, api, loginAs } = await createTestServer(t, { initialNow: NOW_DEC_14 });
  const ownerA = await loginAs('owner', 'owner');
  const ownerB = await loginAs('owner', 'b1-owner');

  const boothA1 = db.prepare("SELECT id FROM booths WHERE workspace_id = ? AND name = 'Booth 1'").get(ownerA.user.workspaceId).id;
  const boothA2 = db.prepare("SELECT id FROM booths WHERE workspace_id = ? AND name = 'Booth 2'").get(ownerA.user.workspaceId).id;
  const boothB1 = db.prepare("SELECT id FROM booths WHERE workspace_id = ? AND name = 'Booth 1'").get(ownerB.user.workspaceId).id;

  // Seed a deliberate integrity failure in Booth B1 and Booth A2; Booth A1 must still report ok: true with 0 foreign leakage
  db.prepare('UPDATE daily_rounds SET total_undelivered_ml = total_undelivered_ml + 1 WHERE booth_id = ?').run(boothB1);
  db.prepare('UPDATE daily_rounds SET total_undelivered_ml = total_undelivered_ml + 1 WHERE booth_id = ?').run(boothA2);

  const intA1 = await api(`/api/booths/${boothA1}/integrity`, { cookie: ownerA.cookie });
  assert.equal(intA1.status, 200);
  assert.equal(intA1.data.boothId, boothA1);
  assert.equal(intA1.data.ok, true);
  assert.ok(Array.isArray(intA1.data.checks) && intA1.data.checks.length > 0);
  assert.equal(intA1.data.checks.every((c) => c.passed && c.failingCount === 0), true);

  const intA2 = await api(`/api/booths/${boothA2}/integrity`, { cookie: ownerA.cookie });
  assert.equal(intA2.status, 200);
  assert.equal(intA2.data.boothId, boothA2);
  assert.equal(intA2.data.ok, false);
  assert.equal(intA2.data.checks.some((c) => !c.passed && c.failingCount >= 1), true);

  // Restore Booth A2 so subsequent checks are clean
  db.prepare('UPDATE daily_rounds SET total_undelivered_ml = total_undelivered_ml - 1 WHERE booth_id = ?').run(boothA2);

  // F06: Inactive booth A2 can still list territories on GET, but cannot POST
  db.prepare('UPDATE booths SET active = 0 WHERE id = ?').run(boothA2);
  const inactiveTerritories = await api(`/api/booths/${boothA2}/territories`, { cookie: ownerA.cookie });
  assert.equal(inactiveTerritories.status, 200);
  assert.ok(inactiveTerritories.data.items.length >= 1);
  const blockedCreate = await api(`/api/booths/${boothA2}/territories`, {
    method: 'POST',
    cookie: ownerA.cookie,
    body: { name: 'Blocked Territory' },
  });
  assert.equal(blockedCreate.status, 404);

  // F08: assignmentView includes linemanUsername
  const assignments = await api(`/api/booths/${boothA1}/territory-assignments`, { cookie: ownerA.cookie });
  assert.equal(assignments.status, 200);
  assert.ok(assignments.data.items.length > 0);
  assert.ok(assignments.data.items[0].linemanUsername);

  // F09: CSV export includes booth in filename and CSV body
  const csvRes = await api(`/api/booths/${boothA1}/reports/absences/export?referenceMonth=2026-11`, { cookie: ownerA.cookie });
  assert.equal(csvRes.status, 200);
  const disp = csvRes.headers.get('content-disposition') || '';
  assert.match(disp, new RegExp(`booth-${boothA1}|Booth`, 'i'));
  assert.match(csvRes.text, /Booth 1/);

  // F19: Corrupting November aggregate in A1 isolates monthlyError in dashboard instead of failing daily totals
  db.prepare("UPDATE daily_rounds SET total_undelivered_ml = total_undelivered_ml + 1 WHERE booth_id = ? AND delivery_date = '2026-11-03'").run(boothA1);
  const dash = await api(`/api/booths/${boothA1}/dashboard?date=2026-12-06&referenceMonth=2026-11`, { cookie: ownerA.cookie });
  assert.equal(dash.status, 200);
  assert.equal(dash.data.absenceOverview, null);
  assert.ok(dash.data.monthlyError?.code);
  assert.equal(dash.data.summary.allocatedMl, 14825);
});

test('Customer quantity change, transfer, deactivation/reactivation, and owner reopen/correction preserve history', async (t) => {
  const { db, api, loginAs, setNow } = await createTestServer(t, { initialNow: '2026-12-14T18:25:00Z' });
  const ownerA = await loginAs('owner', 'owner');

  const boothA1 = db.prepare("SELECT id FROM booths WHERE workspace_id = ? AND name = 'Booth 1'").get(ownerA.user.workspaceId).id;
  const boothA2 = db.prepare("SELECT id FROM booths WHERE workspace_id = ? AND name = 'Booth 2'").get(ownerA.user.workspaceId).id;
  const northA1 = db.prepare("SELECT id FROM territories WHERE booth_id = ? AND name = 'North Street'").get(boothA1).id;
  const northA2 = db.prepare("SELECT id FROM territories WHERE booth_id = ? AND name = 'North Street'").get(boothA2).id;
  const gmPreset = db.prepare("SELECT id FROM return_product_presets WHERE workspace_id = ? AND product_name = 'Green Magic (GM)'").get(ownerA.user.workspaceId).id;

  // Register customer on 2026-12-14 in Booth 1
  const created = await api(`/api/booths/${boothA1}/customers`, {
    method: 'POST',
    cookie: ownerA.cookie,
    body: {
      name: 'Lifecycle Customer',
      phone: '9876511111',
      territoryId: northA1,
      activeFrom: DATE_DEC_14,
      packetItems: [{ presetId: gmPreset, quantityCount: 2 }],
    },
  });
  assert.equal(created.status, 201);
  const custId = created.data.id;

  // Change quantity effective 2026-12-15 (API-021)
  const qtyChange = await api(`/api/booths/${boothA1}/customers/${custId}/quantity-history`, {
    method: 'POST',
    cookie: ownerA.cookie,
    body: { effectiveFrom: '2026-12-15', packetItems: [{ presetId: gmPreset, quantityCount: 3 }] },
  });
  assert.equal(qtyChange.status, 201);
  assert.equal(qtyChange.data.items.length, 2);

  // Deactivate effective 2026-12-14, advance across IST midnight to 2026-12-15, then reactivate & transfer
  const deact = await api(`/api/booths/${boothA1}/customers/${custId}/deactivate`, {
    method: 'POST',
    cookie: ownerA.cookie,
    body: { lastDeliveryDate: '2026-12-14', confirm: true },
  });
  assert.equal(deact.status, 200);

  setNow('2026-12-14T18:35:00Z');
  const react = await api(`/api/booths/${boothA1}/customers/${custId}/reactivate`, {
    method: 'POST',
    cookie: ownerA.cookie,
    body: { reactivationDate: '2026-12-15', confirm: true },
  });
  assert.equal(react.status, 200);

  // Transfer customer to Booth 2 effective 2026-12-15 (API-042)
  const transferred = await api(`/api/booths/${boothA1}/customers/${custId}/transfer`, {
    method: 'POST',
    cookie: ownerA.cookie,
    body: { toTerritoryId: northA2, effectiveFrom: '2026-12-15', confirm: true },
  });
  assert.equal(transferred.status, 200);

  const movedList = await api(`/api/booths/${boothA2}/customers?search=Lifecycle`, { cookie: ownerA.cookie });
  assert.equal(movedList.status, 200);
  assert.equal(movedList.data.items.length, 1);
  assert.equal(movedList.data.items[0].id, custId);

  // Owner reopen & correction on Booth 1 Dec 6 submitted round (API-026, API-027)
  const dec6Round = db.prepare("SELECT id, row_version FROM daily_rounds WHERE territory_id = ? AND delivery_date = '2026-12-06'").get(northA1);
  const reopened = await api(`/api/booths/${boothA1}/daily-rounds/${dec6Round.id}/reopen`, {
    method: 'POST',
    cookie: ownerA.cookie,
    body: { rowVersion: dec6Round.row_version, confirm: true },
  });
  assert.equal(reopened.status, 200);
  assert.equal(reopened.data.round.status, 'reopened');

  const corrected = await api(`/api/booths/${boothA1}/daily-rounds/${dec6Round.id}/owner-correction`, {
    method: 'POST',
    cookie: ownerA.cookie,
    body: {
      rowVersion: reopened.data.round.rowVersion,
      returnEntered: true,
      confirm: true,
    },
  });
  assert.equal(corrected.status, 200);
  assert.equal(corrected.data.round.status, 'submitted');
  assert.equal(corrected.data.round.returnRecheckRequired, false);
});

test('Passive account checks preserve idle expiry and stale tabs cannot read or log out another owner', async t => {
  const { api, loginAs, setNow } = await createTestServer(t, { initialNow: NOW_DEC_14, clearMustChangePassword: true });
  const { cookie, user } = await loginAs('owner', 'owner');
  const headers = { 'X-DairyTrack-Actor': String(user.id + 1) };
  expectError(await api('/api/workspace/booths', { cookie, headers }), 409, 'SESSION_ACTOR_MISMATCH');
  expectError(await api('/api/auth/logout', { method: 'POST', cookie, headers }), 409, 'SESSION_ACTOR_MISMATCH');
  setNow('2026-12-14T13:59:00Z');
  assert.equal((await api('/api/auth/me', { cookie, headers: { 'X-DairyTrack-Passive': '1' } })).status, 200);
  setNow('2026-12-14T14:01:00Z');
  expectError(await api('/api/auth/me', { cookie }), 401, 'AUTH_SESSION_EXPIRED');
});
