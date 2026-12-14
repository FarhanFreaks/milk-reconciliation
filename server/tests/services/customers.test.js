import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { runIntegrityChecks } from '../../src/db/integrity.js';
import { seedTenantDemo } from '../../scripts/seed-demo.js';
import { CustomerService } from '../../src/services/customerService.js';
import { refreshDraftRoster } from '../../src/services/draftRosterService.js';

function setup(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'dairytrack-customers-'));
  const db = openDatabase(path.join(directory, 'test.db'));
  t.after(() => {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  runMigrations(db, { backupDir: path.join(directory, 'backups'), allowTenantMigration: true });
  db.transaction(() => seedTenantDemo(db)).immediate();
  const booth = db.prepare("SELECT * FROM booths WHERE name = 'Booth 1' ORDER BY id LIMIT 1").get();
  const otherBooth = db.prepare('SELECT * FROM booths WHERE workspace_id = ? AND id <> ?').get(booth.workspace_id, booth.id);
  const foreignBooth = db.prepare('SELECT * FROM booths WHERE workspace_id <> ? LIMIT 1').get(booth.workspace_id);
  const territoryFor = selected => db.prepare('SELECT * FROM territories WHERE booth_id = ? ORDER BY id LIMIT 1').get(selected.id);
  let now = Date.parse('2026-12-14T06:00:00Z');
  const clock = () => now;
  const setDate = date => { now = Date.parse(date + 'T06:00:00Z'); };
  const serviceFor = selected => new CustomerService(db, { workspaceId: selected.workspace_id, boothId: selected.id }, { clock });
  const service = serviceFor(booth);
  const otherService = serviceFor(otherBooth);
  const foreignService = serviceFor(foreignBooth);
  const gm = db.prepare("SELECT * FROM return_product_presets WHERE workspace_id = ? AND product_name LIKE 'Green Magic%'").get(booth.workspace_id);
  const delite = db.prepare("SELECT * FROM return_product_presets WHERE workspace_id = ? AND product_name = 'Delite'").get(booth.workspace_id);
  const foreignPreset = db.prepare('SELECT id FROM return_product_presets WHERE workspace_id = ? LIMIT 1').get(foreignBooth.workspace_id);
  const packetItems = [{ presetId: gm.id, quantityCount: 1 }];
  const territory = territoryFor(booth);
  const otherTerritory = territoryFor(otherBooth);
  const foreignTerritory = territoryFor(foreignBooth);
  const registration = { name: 'New Customer', phone: '+91 12345', territoryId: territory.id, activeFrom: '2026-12-14', packetItems };
  return { db, service, otherService, foreignService, territory, otherTerritory, foreignTerritory, gm, delite, foreignPreset, registration, setDate };
}

const errorCode = code => error => error.code === code;
const businessRule = name => error => error.code === 'BUSINESS_RULE_VIOLATION' && error.details?.rule === name;
function healthy(db) {
  const report = runIntegrityChecks(db, { today: '2026-12-14' });
  assert.equal(report.ok, true, JSON.stringify(report.checks.filter(check => !check.passed)));
}

function makeDraft(db, territory) {
  const assignment = db.prepare('SELECT * FROM territory_assignments WHERE territory_id = ? AND effective_to IS NULL').get(territory.id);
  const timestamp = '2026-12-14T06:00:00Z';
  const roundId = Number(db.prepare(`INSERT INTO daily_rounds (workspace_id, booth_id, territory_id, delivery_date,
    lineman_user_id, allocated_ml, quantity_mode, created_by_user_id, created_at, updated_at)
    VALUES (?, ?, ?, '2026-12-14', ?, 0, 'packets', ?, ?, ?)`)
    .run(territory.workspace_id, territory.booth_id, territory.id, assignment.lineman_user_id,
      assignment.lineman_user_id, timestamp, timestamp).lastInsertRowid);
  const getRound = () => db.prepare('SELECT * FROM daily_rounds WHERE id = ?').get(roundId);
  db.transaction(() => refreshDraftRoster(db, getRound(), '2026-12-14', timestamp)).immediate();
  return getRound;
}

test('Customer registration derives packet totals, permits duplicate names and rejects foreign presets and territories', t => {
  const { db, service, otherService, foreignService, foreignTerritory, foreignPreset, registration } = setup(t);
  const customer = service.create(registration);
  assert.equal(customer.currentQuantityMl, 500);
  assert.equal(customer.currentPacketItems[0].lineTotalMl, 500);
  const sameName = service.create(registration);
  assert.notEqual(customer.id, sameName.id);
  assert.equal(service.list({ search: 'New Customer' }).length, 2);
  assert.equal(service.list({ search: `CUS-${String(customer.id).padStart(4, '0')}` })[0].id, customer.id);
  assert.equal(service.update(customer.id, { name: 'Renamed', phone: null }).id, customer.id);
  assert.throws(() => service.create({ ...registration, quantityMl: 500 }), errorCode('VALIDATION_ERROR'));
  assert.throws(() => service.create({ ...registration, territoryId: foreignTerritory.id }), errorCode('NOT_FOUND'));
  assert.throws(() => service.create({ ...registration, packetItems: [{ presetId: foreignPreset.id, quantityCount: 1 }] }), errorCode('NOT_FOUND'));
  assert.throws(() => otherService.quantityHistory(customer.id), errorCode('NOT_FOUND'));
  assert.throws(() => foreignService.update(customer.id, { name: 'Forbidden' }), errorCode('NOT_FOUND'));
  assert.equal(service.history(customer.id).servicePeriods.length, 1);
  healthy(db);
});

test('Quantity history is effective-dated, permits same-total changes and preserves locked rounds', t => {
  const { db, service, territory, gm, delite, setDate } = setup(t);
  const customer = service.list({ search: 'Murugan' })[0];
  const original = db.prepare('SELECT * FROM daily_rounds WHERE territory_id = ? ORDER BY id').all(territory.id);
  assert.throws(() => service.changeQuantity(customer.id, { effectiveFrom: '2026-11-10', packetItems: [{ presetId: gm.id, quantityCount: 2 }] }), errorCode('QTY_EFFECTIVE_DATE_LOCKED'));
  const history = service.changeQuantity(customer.id, { effectiveFrom: '2026-12-15', packetItems: [{ presetId: delite.id, quantityCount: 2 }] });
  assert.equal(history.length, 2);
  assert.equal(history[0].effectiveTo, '2026-12-14');
  assert.equal(history[1].quantityMl, 1000);
  assert.equal(service.list({ search: 'Murugan' })[0].currentPacketItems[0].presetId, gm.id);
  setDate('2026-12-15');
  assert.equal(service.list({ search: 'Murugan' })[0].currentPacketItems[0].presetId, delite.id);
  assert.deepEqual(db.prepare('SELECT * FROM daily_rounds WHERE territory_id = ? ORDER BY id').all(territory.id), original);
  healthy(db);
});

test('Deactivation is inclusive; reactivation preserves identity and earlier service periods', t => {
  const { db, service, registration, setDate } = setup(t);
  const customer = service.create(registration);
  assert.equal(service.deactivate(customer.id, { lastDeliveryDate: '2026-12-14', confirm: true }).active, true);
  setDate('2026-12-15');
  assert.equal(service.list({ status: 'inactive', search: 'New Customer' })[0].active, false);
  const result = service.reactivate(customer.id, { reactivationDate: '2026-12-16', confirm: true });
  assert.equal(result.customer.id, customer.id);
  assert.equal(result.customer.active, false);
  assert.equal(result.servicePeriods.length, 2);
  assert.throws(() => service.reactivate(customer.id, { reactivationDate: '2026-12-17', confirm: true }), businessRule('CUSTOMER_ALREADY_ACTIVE'));
  setDate('2026-12-16');
  assert.equal(service.list({ search: 'New Customer' })[0].active, true);
  assert.equal(service.quantityHistory(customer.id).length, 1);
  healthy(db);
});

test('Cross-booth scheduled transfer changes current management only on effective date and cannot cross workspaces', t => {
  const { db, service, otherService, otherTerritory, foreignTerritory, setDate } = setup(t);
  const customer = service.list({ search: 'Murugan' })[0];
  const originalRounds = db.prepare('SELECT * FROM daily_rounds ORDER BY id').all();
  const request = { toTerritoryId: otherTerritory.id, effectiveFrom: '2026-12-15', confirm: true };
  assert.throws(() => service.transfer(customer.id, { ...request, toTerritoryId: foreignTerritory.id }), errorCode('NOT_FOUND'));
  const result = service.transfer(customer.id, request);
  assert.equal(result.customer.id, customer.id);
  assert.equal(result.customer.territoryId, customer.territoryId);
  assert.equal(service.history(customer.id).scheduledMembership.territoryId, otherTerritory.id);
  assert.throws(() => service.transfer(customer.id, { ...request, effectiveFrom: '2026-12-16' }), businessRule('TRANSFER_DATE_LOCKED'));
  setDate('2026-12-15');
  assert.throws(() => service.quantityHistory(customer.id), errorCode('NOT_FOUND'));
  assert.equal(otherService.list({ search: 'Murugan' })[0].id, customer.id);
  assert.equal(service.list({ search: 'Murugan', date: '2026-12-14' })[0].id, customer.id);
  assert.deepEqual(db.prepare('SELECT * FROM daily_rounds ORDER BY id').all(), originalRounds);
  healthy(db);
});

test('Draft refresh adds the full roster, preserves saved packet selections and rolls back incompatible history changes', t => {
  const { db, service, territory, gm, delite, registration } = setup(t);
  const getRound = makeDraft(db, territory);
  const initial = getRound();
  const added = service.create(registration);
  assert.equal(getRound().allocated_ml, initial.allocated_ml + 500);
  assert.equal(getRound().row_version, initial.row_version + 1);
  const customer = service.list({ search: 'Murugan' })[0];
  const round = getRound();
  const timestamp = '2026-12-14T06:00:00Z';
  db.prepare(`INSERT INTO daily_customer_entries (workspace_id, daily_round_id, customer_id,
    regular_quantity_ml_snapshot, undelivered_ml, absence_type, created_at, updated_at)
    VALUES (?, ?, ?, 1000, 500, 'partial', ?, ?)`).run(round.workspace_id, round.id, customer.id, timestamp, timestamp);
  db.prepare(`INSERT INTO daily_absence_packets (workspace_id, daily_round_id, customer_id, product_preset_id, quantity_count)
    VALUES (?, ?, ?, ?, 1)`).run(round.workspace_id, round.id, customer.id, gm.id);
  db.transaction(() => refreshDraftRoster(db, getRound(), '2026-12-14', timestamp)).immediate();
  const before = getRound();
  const oldHistory = service.quantityHistory(customer.id);
  assert.throws(() => service.changeQuantity(customer.id, { effectiveFrom: '2026-12-14', packetItems: [{ presetId: delite.id, quantityCount: 2 }] }), businessRule('DRAFT_ABSENCE_CONFLICT'));
  assert.deepEqual(service.quantityHistory(customer.id), oldHistory);
  assert.deepEqual(getRound(), before);
  service.changeQuantity(customer.id, { effectiveFrom: '2026-12-14', packetItems: [{ presetId: gm.id, quantityCount: 3 }] });
  assert.equal(getRound().allocated_ml, before.allocated_ml + 500);
  assert.equal(getRound().total_undelivered_ml, 500);
  assert.equal(getRound().row_version, before.row_version + 1);
  assert.equal(db.prepare('SELECT quantity_count FROM daily_absence_packets WHERE daily_round_id = ? AND customer_id = ?').get(round.id, customer.id).quantity_count, 1);
  assert.ok(added.id);
  healthy(db);
});

test('Same-day transfer refreshes both draft rosters and keeps the customer ID', t => {
  const { db, service, otherService, territory, otherTerritory } = setup(t);
  const sourceRound = makeDraft(db, territory);
  const destinationRound = makeDraft(db, otherTerritory);
  const sourceBefore = sourceRound();
  const destinationBefore = destinationRound();
  const customer = service.list({ search: 'Murugan' })[0];
  service.transfer(customer.id, { toTerritoryId: otherTerritory.id, effectiveFrom: '2026-12-14', confirm: true });
  assert.equal(sourceRound().allocated_ml, sourceBefore.allocated_ml - customer.currentQuantityMl);
  assert.equal(destinationRound().allocated_ml, destinationBefore.allocated_ml + customer.currentQuantityMl);
  assert.equal(sourceRound().row_version, sourceBefore.row_version + 1);
  assert.equal(destinationRound().row_version, destinationBefore.row_version + 1);
  assert.equal(otherService.list({ search: 'Murugan' })[0].id, customer.id);
  healthy(db);
});

test('Registration replay survives preset changes and preserves exactly one set of dependent rows', t => {
  const { db, service, registration, gm, territory } = setup(t);
  const user = db.prepare("SELECT id FROM users WHERE role = 'owner' AND workspace_id = ?").get(gm.workspace_id);
  const options = { userId: user.id, idempotencyKey: 'registration-attempt-1' };
  const draft = makeDraft(db, territory);
  const original = draft();
  const created = service.create(registration, options);
  const after = draft();
  assert.equal(after.allocated_ml, original.allocated_ml + 500);
  db.prepare('UPDATE return_product_presets SET active = 0 WHERE id = ?').run(gm.id);
  assert.deepEqual(service.create(registration, options), created);
  assert.throws(() => service.create({ ...registration, name: 'Different' }, options), errorCode('CONFLICT_DUPLICATE'));
  assert.deepEqual(draft(), after);
  assert.equal(service.list({ search: registration.name }).length, 1);
  assert.equal(service.history(created.id).servicePeriods.length, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM customer_territory_history WHERE customer_id = ?').get(created.id).n, 1);
  const history = service.quantityHistory(created.id);
  assert.equal(history.length, 1);
  assert.equal(history[0].packetItems.length, 1);
});

test('A stale customer edit cannot append a requirement or change service or territory', t => {
  const { service, otherTerritory, registration, db } = setup(t);
  const { id, rowVersion } = service.create(registration);
  const updated = service.changeQuantity(id, {
    effectiveFrom: '2026-12-15', packetItems: registration.packetItems, rowVersion,
  });
  const conflict = errorCode('VERSION_CONFLICT');
  assert.throws(() => service.changeQuantity(id, {
    effectiveFrom: '2026-12-16', packetItems: registration.packetItems, rowVersion,
  }), conflict);
  assert.throws(() => service.deactivate(id, { lastDeliveryDate: '2026-12-15', confirm: true, rowVersion }), conflict);
  assert.throws(() => service.transfer(id, {
    effectiveFrom: '2026-12-16', toTerritoryId: otherTerritory.id, confirm: true, rowVersion,
  }), conflict);
  assert.throws(() => service.update(id, { phone: null, rowVersion }), conflict);
  assert.equal(service.history(id).servicePeriods[0].activeUntil, null);
  assert.equal(service.history(id).scheduledMembership, null);
  assert.deepEqual(service.quantityHistory(id), updated);
  healthy(db);
});
