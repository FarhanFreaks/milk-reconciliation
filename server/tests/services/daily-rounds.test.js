import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { runIntegrityChecks } from '../../src/db/integrity.js';
import { seedTenantDemo } from '../../scripts/seed-demo.js';
import { DailyRoundService } from '../../src/services/dailyRoundService.js';
import { UserRepository, publicUser } from '../../src/repositories/userRepository.js';

function setup(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'dairytrack-rounds-'));
  const db = openDatabase(path.join(directory, 'test.db'));
  t.after(() => {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  runMigrations(db, { backupDir: path.join(directory, 'backups'), allowTenantMigration: true });
  db.transaction(() => seedTenantDemo(db)).immediate();
  const users = new UserRepository(db);
  const owner = publicUser(users.findForLogin('owner'));
  const lineman = publicUser(users.findForLogin('lineman1'));
  const otherLineman = publicUser(users.findForLogin('lineman2'));
  const scope = { workspaceId: owner.workspaceId, boothId: lineman.boothId };
  let now = Date.parse('2026-12-14T06:00:00Z');
  const clock = () => now;
  const ownerService = new DailyRoundService(db, owner, scope, { clock });
  const linemanService = new DailyRoundService(db, lineman, undefined, { clock });
  const otherService = new DailyRoundService(db, otherLineman, undefined, { clock });
  const territory = db.prepare(`SELECT * FROM territories WHERE booth_id = ? AND name = 'North Street'`).get(scope.boothId);
  const foreignTerritory = db.prepare('SELECT * FROM territories WHERE workspace_id <> ? LIMIT 1').get(scope.workspaceId);
  const foreignPreset = db.prepare('SELECT id FROM return_product_presets WHERE workspace_id <> ? LIMIT 1').get(scope.workspaceId);
  const otherBooth = db.prepare('SELECT id FROM booths WHERE workspace_id = ? AND id <> ? LIMIT 1').get(scope.workspaceId, scope.boothId);
  const otherBoothService = new DailyRoundService(db, owner, { workspaceId: scope.workspaceId, boothId: otherBooth.id }, { clock });
  const request = { territoryId: territory.id, date: '2026-12-14' };
  return { db, owner, lineman, ownerService, linemanService, otherService, otherBoothService,
    foreignTerritory, foreignPreset, territory, request, setDate: date => { now = Date.parse(date + 'T06:00:00Z'); } };
}
const errorCode = code => error => error.code === code;
const businessRule = name => error => error.code === 'BUSINESS_RULE_VIOLATION' && error.details?.rule === name;
function assertHealthy(db) {
  const report = runIntegrityChecks(db, { today: '2026-12-14' });
  assert.equal(report.ok, true, JSON.stringify(report.checks.filter(check => !check.passed)));
}

function selectPackets(customer, count) {
  return { customerId: customer.customerId, packetItems: customer.regularPacketItems.map(packet => ({
    presetId: packet.presetId, quantityCount: count ?? packet.quantityCount,
  })) };
}

test('Round preview is read-only; draft creation snapshots all eligible customers and blocks duplicate and foreign rounds', t => {
  const { db, linemanService, ownerService, otherService, otherBoothService, request, foreignTerritory } = setup(t);
  const count = () => db.prepare('SELECT COUNT(*) AS total FROM daily_rounds').get().total;
  const before = count();
  const preview = linemanService.byDate(request);
  assert.equal(preview.state, 'not_started');
  assert.equal(preview.round, null);
  assert.equal(preview.customers.length, 8);
  assert.equal(count(), before);
  const created = linemanService.create(request);
  assert.equal(created.round.allocatedMl, 8825);
  assert.equal(created.round.rowVersion, 1);
  assert.equal(created.customers.length, 8);
  assert.equal(created.round.expectedReturnMl, 0);
  assert.equal(created.round.returnEntered, false);
  assert.equal(count(), before + 1);
  assert.throws(() => ownerService.create(request), errorCode('CONFLICT_DUPLICATE'));
  assert.throws(() => otherService.byDate(request), errorCode('FORBIDDEN_TERRITORY'));
  assert.throws(() => otherBoothService.byId(created.round.id), errorCode('NOT_FOUND'));
  assert.throws(() => ownerService.byDate({ ...request, territoryId: foreignTerritory.id }), errorCode('NOT_FOUND'));
  assertHealthy(db);
});

test('Packet absence, extra sale and independent return totals are calculated from selections', t => {
  const { db, linemanService, request } = setup(t);
  const created = linemanService.create(request);
  const lakshmi = created.customers.find(customer => customer.name === 'Lakshmi');
  const selvi = created.customers.find(customer => customer.name === 'Selvi');
  const priya = created.customers.find(customer => customer.name === 'Priya');
  const raja = created.customers.find(customer => customer.name === 'Raja');
  const delite = lakshmi.regularPacketItems[0].presetId;
  const gm = priya.regularPacketItems[0].presetId;
  const fcm = selvi.regularPacketItems.find(packet => packet.unitVolumeMl === 165).presetId;
  const saved = linemanService.save(created.round.id, {
    rowVersion: 1,
    entries: [selectPackets(lakshmi), { customerId: selvi.customerId, packetItems: [{ presetId: fcm, quantityCount: 5 }] },
      selectPackets(priya, 1), selectPackets(raja)],
    extraSaleItems: [{ presetId: delite, quantityCount: 1 }, { presetId: gm, quantityCount: 1 }],
    returnItems: [{ presetId: delite, quantityCount: 2 }, { presetId: fcm, quantityCount: 4 }],
  });
  assert.equal(saved.round.totalUndeliveredMl, 2825);
  assert.equal(saved.round.extraSalesMl, 1000);
  assert.equal(saved.round.expectedReturnMl, 1825);
  assert.equal(saved.round.actualReturnMl, 1660);
  assert.equal(saved.round.differenceMl, -165);
  assert.equal(saved.round.reconciliationStatus, 'mismatch');
  assert.equal(saved.permissions.canSubmit, true);
  assert.equal(saved.customers.find(customer => customer.customerId === priya.customerId).entry.absenceType, 'partial');
  assert.equal(saved.customers.find(customer => customer.customerId === lakshmi.customerId).entry.absenceType, 'full');
  const submitted = linemanService.submit(created.round.id, { rowVersion: saved.round.rowVersion, confirm: true });
  assert.equal(submitted.state, 'submitted');
  assert.equal(submitted.round.differenceMl, -165);
  assert.equal(submitted.permissions.canEdit, false);
  assertHealthy(db);
});

test('Invalid retained sale remains visible, blocks submission, and is never silently clamped', t => {
  const { db, linemanService, request } = setup(t);
  const created = linemanService.create(request);
  const customer = created.customers.find(item => item.name === 'Lakshmi');
  const sale = customer.regularPacketItems.map(item => ({ presetId: item.presetId, quantityCount: 1 }));
  const first = linemanService.save(created.round.id, { rowVersion: 1, entries: [selectPackets(customer)],
    extraSaleItems: sale, returnEntered: true, returnItems: [] });
  const invalid = linemanService.save(created.round.id, { rowVersion: first.round.rowVersion, entries: [] });
  assert.equal(invalid.round.extraSalesMl, 500);
  assert.equal(invalid.round.expectedReturnMl, null);
  assert.equal(invalid.round.differenceMl, null);
  assert.equal(invalid.extraSaleItems[0].quantityCount, 1);
  assert.equal(invalid.permissions.canSubmit, false);
  assert.throws(() => linemanService.submit(created.round.id, { rowVersion: invalid.round.rowVersion, confirm: true }), businessRule('EXTRA_SALE_EXCEEDS_UNDELIVERED'));
  const fixed = linemanService.save(created.round.id, { rowVersion: invalid.round.rowVersion, extraSaleItems: [] });
  assert.equal(fixed.round.expectedReturnMl, 0);
  assert.equal(fixed.round.reconciliationStatus, 'matched');
  assertHealthy(db);
});

test('Explicit no return is distinct from missing return; stale and malformed writes roll back', t => {
  const { db, linemanService, request, foreignPreset } = setup(t);
  const created = linemanService.create(request);
  const id = created.round.id;
  const customer = created.customers[0];
  assert.throws(() => linemanService.submit(id, { rowVersion: 1, confirm: true }), businessRule('RETURN_NOT_ENTERED'));
  assert.throws(() => linemanService.save(id, { rowVersion: 1, actualReturnMl: 0 }), errorCode('VALIDATION_ERROR'));
  assert.throws(() => linemanService.save(id, { rowVersion: 1, entries: [selectPackets(customer, 1000)] }), businessRule('ABSENCE_EXCEEDS_REGULAR'));
  assert.throws(() => linemanService.save(id, { rowVersion: 1, returnItems: [{ presetId: foreignPreset.id, quantityCount: 1 }] }), errorCode('NOT_FOUND'));
  assert.equal(linemanService.byId(id).round.rowVersion, 1);
  const empty = linemanService.save(id, { rowVersion: 1, returnItems: [] });
  assert.equal(empty.round.actualReturnMl, null);
  assert.throws(() => linemanService.save(id, { rowVersion: 1, returnEntered: true }), error => error.code === 'VERSION_CONFLICT' && error.details.round.rowVersion === 2);
  const zero = linemanService.save(id, { rowVersion: 2, returnEntered: true, returnItems: [] });
  assert.equal(zero.round.actualReturnMl, 0);
  assert.equal(zero.permissions.canSubmit, true);
  assertHealthy(db);
});

test('Owner can submit on behalf of assigned deliveryman; locked and overdue rounds reject edits', t => {
  const { db, owner, lineman, ownerService, linemanService, request, setDate } = setup(t);
  const created = ownerService.create(request);
  assert.equal(created.round.createdByUserId, owner.id);
  assert.equal(created.round.linemanUserId, lineman.id);
  const saved = ownerService.save(created.round.id, { rowVersion: 1, returnEntered: true });
  const submitted = ownerService.submit(created.round.id, { rowVersion: saved.round.rowVersion, confirm: true });
  assert.equal(submitted.round.submittedByOwner, true);
  assert.equal(submitted.round.submittedByUserId, owner.id);
  assert.equal(linemanService.byId(created.round.id).state, 'submitted');
  assert.throws(() => linemanService.save(created.round.id, { rowVersion: 3, entries: [] }), errorCode('ROUND_LOCKED'));
  setDate('2026-12-15');
  const next = linemanService.create({ ...request, date: '2026-12-15' });
  setDate('2026-12-16');
  assert.equal(linemanService.byId(next.round.id).permissions.canEdit, false);
  assert.throws(() => linemanService.save(next.round.id, { rowVersion: 1, returnEntered: true }), errorCode('DATE_NOT_ALLOWED'));
  assert.throws(() => ownerService.create({ ...request, date: '2026-12-13' }), errorCode('DATE_NOT_ALLOWED'));
  assertHealthy(db);
});

test('Deliveryman home and history are scoped to the account; historical round roster is preserved', t => {
  const { linemanService, otherService, request } = setup(t);
  const home = linemanService.home({});
  assert.equal(home.length, 1);
  assert.equal(home[0].territoryId, request.territoryId);
  assert.equal(home[0].roundState, 'not_started');
  const history = linemanService.history({});
  assert.ok(history.length > 0);
  assert.ok(history.every(round => round.territoryId === request.territoryId));
  const historic = linemanService.byDate({ ...request, date: '2026-12-06' });
  assert.equal(historic.customers.length, 8);
  assert.equal(historic.round.differenceMl, -165);
  assert.equal(historic.permissions.canEdit, false);
  assert.throws(() => otherService.byId(historic.round.id), errorCode('FORBIDDEN_TERRITORY'));
  assert.throws(() => linemanService.history({ from: '2026-01-01' }), errorCode('VALIDATION_ERROR'));
});
