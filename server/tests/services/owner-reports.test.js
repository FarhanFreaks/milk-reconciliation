import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { runIntegrityChecks } from '../../src/db/integrity.js';
import { seedTenantDemo } from '../../scripts/seed-demo.js';
import { UserRepository, publicUser } from '../../src/repositories/userRepository.js';
import { OwnerReportService, reportCsv } from '../../src/services/ownerReportService.js';
import { OwnerCorrectionService } from '../../src/services/ownerCorrectionService.js';
import { CustomerService } from '../../src/services/customerService.js';
import { collectionMapping, collectionForDate } from '../../src/utils/reportDates.js';

const clock = () => Date.parse('2026-12-15T06:00:00Z');
const errorCode = code => error => error.code === code;
const ruleCode = code => error => error.details?.rule === code;

function setup(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'dairytrack-owner-'));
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
  const scope = { workspaceId: owner.workspaceId, boothId: lineman.boothId };
  const reports = new OwnerReportService(db, owner, scope, { clock });
  const corrections = new OwnerCorrectionService(db, owner, scope, { clock });
  const otherBooth = db.prepare('SELECT id FROM booths WHERE workspace_id = ? AND id <> ?').get(scope.workspaceId, scope.boothId);
  const otherScope = { ...scope, boothId: otherBooth.id };
  const foreignTerritory = db.prepare('SELECT id FROM territories WHERE workspace_id <> ? LIMIT 1').get(scope.workspaceId);
  const foreignBooth = db.prepare('SELECT id FROM booths WHERE workspace_id <> ? LIMIT 1').get(scope.workspaceId);
  const north = db.prepare("SELECT id FROM territories WHERE booth_id = ? AND name = 'North Street'").get(scope.boothId);
  const round = db.prepare("SELECT * FROM daily_rounds WHERE territory_id = ? AND delivery_date = '2026-12-06'").get(north.id);
  return { db, owner, lineman, scope, otherScope, reports, corrections, foreignTerritory, foreignBooth, north, round };
}

function healthy(db) {
  const result = runIntegrityChecks(db, { today: '2026-12-15' });
  assert.equal(result.ok, true, JSON.stringify(result.checks.filter(check => !check.passed)));
}

function reportTotals(report) {
  const detail = report.rows.flatMap(row => row.absences);
  return {
    fullDays: report.rows.reduce((sum, row) => sum + row.completeAbsenceDays, 0),
    fullMl: detail.filter(row => row.type === 'full').reduce((sum, row) => sum + row.undeliveredMl, 0),
    partialMl: report.rows.reduce((sum, row) => sum + row.partialAbsenceMl, 0),
    customers: report.rows.length,
  };
}

test('Collection mapping handles 16th boundary, year rollover and leap February', () => {
  assert.deepEqual(collectionMapping('2026-12-16'), {
    collectionPeriod: { start: '2026-12-16', end: '2027-01-15' },
    referenceMonth: { start: '2026-11-01', end: '2026-11-30' },
  });
  assert.equal(collectionForDate('2026-12-15').referenceMonth.start, '2026-10-01');
  assert.equal(collectionForDate('2026-12-16').referenceMonth.start, '2026-11-01');
  assert.equal(collectionMapping('2028-03-16').referenceMonth.end, '2028-02-29');
  assert.throws(() => collectionMapping('2026-12-15'), errorCode('VALIDATION_ERROR'));
});

test('Dashboard uses submitted-only totals, reports missing allocation as a preview and isolates booths', t => {
  const { db, reports, owner, otherScope, foreignBooth, foreignTerritory } = setup(t);
  const before = db.prepare('SELECT COUNT(*) AS count FROM daily_rounds').get().count;
  const dashboard = reports.dashboard({ date: '2026-12-06', referenceMonth: '2026-11' });
  assert.deepEqual(dashboard.summary, { activeTerritories: 3, submitted: 2, draft: 0, reopened: 0, missing: 1,
    allocatedMl: 14825, undeliveredMl: 2825, extraSalesMl: 1000, expectedReturnMl: 1825,
    actualReturnMl: 1660, differenceMl: -165, matched: 1, mismatched: 1, pendingReturn: 0 });
  const missing = dashboard.territories.find(row => row.displayState === 'missing');
  assert.equal(missing.allocatedMl, 4000);
  assert.equal(missing.totalUndeliveredMl, null);
  assert.equal(dashboard.absenceOverview.completeAbsenceDays, 7);
  assert.equal(reports.dashboard({ date: '2026-12-06' }).absenceOverview.referenceMonth.start, '2026-10-01');
  const other = new OwnerReportService(db, owner, otherScope, { clock });
  assert.equal(other.dashboard({ date: '2026-12-06' }).summary.allocatedMl, 500);
  assert.throws(() => reports.dashboard({ territoryId: foreignTerritory.id }), errorCode('NOT_FOUND'));
  assert.throws(() => new OwnerReportService(db, owner, { boothId: foreignBooth.id }, { clock }), errorCode('NOT_FOUND'));
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM daily_rounds').get().count, before);
});

test('Monthly report separates full days and partial milk, exports scoped data, and preserves transferred history', t => {
  const { db, scope, otherScope, owner, reports } = setup(t);
  const report = reports.absenceReport({ collectionStart: '2026-12-16' });
  assert.deepEqual(reportTotals(report), { fullDays: 7, fullMl: 7000, partialMl: 2000, customers: 5 });
  assert.equal(report.warnings.unsubmittedDates.length, 0);
  const customer = report.rows.find(row => row.customerName === 'Lakshmi');
  const otherTerritory = db.prepare('SELECT id FROM territories WHERE booth_id = ?').get(otherScope.boothId);
  const customers = new CustomerService(db, scope, { clock });
  customers.transfer(customer.customerId, { toTerritoryId: otherTerritory.id, effectiveFrom: '2026-12-15', confirm: true });
  const historical = reports.absenceReport({ referenceMonth: '2026-11', customerId: customer.customerId });
  assert.equal(historical.rows[0].completeAbsenceDays, 3);
  assert.equal(historical.rows[0].territoryName, 'North Street');
  const other = new OwnerReportService(db, owner, otherScope, { clock });
  assert.throws(() => other.absenceReport({ referenceMonth: '2026-11', customerId: customer.customerId }), errorCode('NOT_FOUND'));
  const csv = reportCsv(historical);
  assert.match(csv, /fullAbsenceMl,partialAbsenceMl,totalUndeliveredMl/);
  assert.match(csv, /"1500","0","1500"/);
  assert.throws(() => reports.absenceReport({ referenceMonth: '2026-11', collectionStart: '2026-12-16' }), errorCode('VALIDATION_ERROR'));
  healthy(db);
});

test('Reopen excludes round from totals; historical correction keeps original submitter and roster after customer transfer', t => {
  const { db, scope, otherScope, owner, reports, corrections, round } = setup(t);
  const original = corrections.byId(round.id);
  assert.equal(original.permissions.canReopen, true);
  const customer = original.customers.find(item => item.name === 'Lakshmi');
  const newTerritory = db.prepare('SELECT id FROM territories WHERE booth_id = ?').get(otherScope.boothId);
  new CustomerService(db, scope, { clock }).transfer(customer.customerId, {
    toTerritoryId: newTerritory.id, effectiveFrom: '2026-12-15', confirm: true,
  });
  const reopened = corrections.reopen(round.id, { rowVersion: round.row_version, confirm: true });
  assert.equal(reopened.round.status, 'reopened');
  assert.equal(reopened.permissions.canCorrect, true);
  const summary = reports.dashboard({ date: '2026-12-06' }).summary;
  assert.equal(summary.reopened, 1);
  assert.equal(summary.submitted, 1);
  assert.equal(summary.allocatedMl, 6000);
  const december = reports.absenceReport({ referenceMonth: '2026-12' });
  assert.ok(december.warnings.reopenedDates.some(item => item.territoryId === round.territory_id && item.date === round.delivery_date));
  assert.equal(december.rows.length, 0);
  assert.throws(() => corrections.correct(round.id, { rowVersion: round.row_version, confirm: true }), errorCode('VERSION_CONFLICT'));
  assert.throws(() => corrections.correct(round.id, { rowVersion: reopened.round.rowVersion, confirm: true, entries: [] }), ruleCode('EXTRA_SALE_EXCEEDS_UNDELIVERED'));
  assert.throws(() => corrections.correct(round.id, {
    rowVersion: reopened.round.rowVersion, confirm: true, entries: [], extraSaleItems: [],
  }), ruleCode('RETURN_RECHECK_REQUIRED'));
  assert.equal(corrections.byId(round.id).round.rowVersion, reopened.round.rowVersion);
  const returns = [{ presetId: original.returnItems[0].presetId, quantityCount: 1 }];
  const corrected = corrections.correct(round.id, { rowVersion: reopened.round.rowVersion, confirm: true, returnItems: returns });
  assert.equal(corrected.round.status, 'submitted');
  assert.equal(corrected.round.submittedByUserId, original.round.submittedByUserId);
  assert.equal(corrected.round.submittedAt, original.round.submittedAt);
  assert.equal(corrected.round.linemanUserId, original.round.linemanUserId);
  assert.equal(corrected.round.allocatedMl, original.round.allocatedMl);
  assert.ok(corrected.customers.some(item => item.customerId === customer.customerId));
  assert.equal(db.prepare('SELECT corrected_by_user_id AS id FROM daily_rounds WHERE id = ?').get(round.id).id, owner.id);
  const other = new OwnerCorrectionService(db, owner, otherScope, { clock });
  assert.throws(() => other.reopen(round.id, { rowVersion: corrected.round.rowVersion, confirm: true }), errorCode('NOT_FOUND'));
  assert.equal(reports.dashboard({ date: '2026-12-06' }).summary.allocatedMl, 14825);
  healthy(db);
});

test('Legacy correction preserves absence and sale aggregates; inactive booth is read only', t => {
  const { db, scope, reports, corrections, round } = setup(t);
  // A controlled legacy round with unknown packet split, retaining the original aggregates.
  db.transaction(() => {
    for (const table of ['daily_absence_packets', 'daily_extra_sale_items', 'daily_round_customer_packets']) {
      db.prepare(`DELETE FROM ${table} WHERE daily_round_id = ?`).run(round.id);
    }
    db.prepare("UPDATE daily_rounds SET quantity_mode = 'legacy' WHERE id = ?").run(round.id);
  })();
  const reopened = corrections.reopen(round.id, { rowVersion: round.row_version, confirm: true });
  const body = { rowVersion: reopened.round.rowVersion, confirm: true };
  assert.throws(() => corrections.correct(round.id, { ...body, extraSaleItems: [] }), ruleCode('PACKET_REQUIREMENT_MISSING'));
  const corrected = corrections.correct(round.id, { ...body, extraSalesNote: 'Checked historical record' });
  assert.equal(corrected.round.totalUndeliveredMl, round.total_undelivered_ml);
  assert.equal(corrected.round.extraSalesMl, round.extra_sales_ml);
  assert.equal(corrected.round.actualReturnMl, round.actual_return_ml);
  db.prepare('UPDATE booths SET active = 0 WHERE id = ?').run(scope.boothId);
  assert.equal(corrections.byId(round.id).permissions.canReopen, false);
  assert.throws(() => corrections.reopen(round.id, { rowVersion: corrected.round.rowVersion, confirm: true }), errorCode('NOT_FOUND'));
  assert.equal(reports.dashboard({ date: '2026-12-06' }).summary.allocatedMl, 14825);
  healthy(db);
});

test('Reconciliation filters, report consistency and CSV formula safety', t => {
  const { db, reports, round } = setup(t);
  assert.equal(reports.reconciliation({ date: '2026-12-06', status: 'missing' }).items.length, 1);
  assert.equal(reports.reconciliation({ date: '2026-12-06', status: 'mismatch' }).items[0].roundId, round.id);
  assert.equal(reports.reconciliation({ from: '2026-12-06', to: '2026-12-07' }).items.length, 2);
  assert.throws(() => reports.reconciliation({ from: '2026-01-01', to: '2026-12-01' }), errorCode('VALIDATION_ERROR'));
  const report = reports.absenceReport({ referenceMonth: '2026-11' });
  report.rows[0].customerName = '=1+1';
  assert.match(reportCsv(report), /"'=1\+1"/);
  db.prepare('UPDATE daily_rounds SET total_undelivered_ml = total_undelivered_ml + 1 WHERE id = ?').run(round.id);
  assert.throws(() => reports.absenceReport({ referenceMonth: '2026-12' }), ruleCode('REPORT_INCONSISTENT'));
});
