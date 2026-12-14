import { AppError } from '../utils/errors.js';
import { OwnerReportRepository } from '../repositories/ownerReportRepository.js';
import { DailyRoundService } from './dailyRoundService.js';
import { AccessPolicy, notFound } from './accessPolicy.js';
import { businessDate, dateOnly, positiveId, invalid } from '../utils/authValidation.js';
import { fields, integer, rule } from '../utils/masterValidation.js';
import { addDays, monthRange, collectionMapping, collectionForDate } from '../utils/reportDates.js';
import { config } from '../config/index.js';
import { runBoothIntegrityChecks } from '../db/integrity.js';

const statuses = ['pending', 'matched', 'mismatch', 'missing', 'draft', 'submitted', 'reopened'];
const key = (territoryId, date) => `${territoryId}:${date}`;

function roundRow(round, issues) {
  return {
    territoryId: round.territory_id,
    territoryName: round.territory_name,
    linemanName: round.lineman_name,
    linemanUsername: round.lineman_username,
    submittedByName: round.submitted_by_name,
    submittedByOwner: round.submitted_by_role === 'owner',
    date: round.delivery_date,
    roundId: round.id,
    displayState: round.status,
    allocatedMl: round.allocated_ml,
    totalUndeliveredMl: round.total_undelivered_ml,
    extraSalesMl: round.extra_sales_ml,
    expectedReturnMl: round.expected_return_ml,
    actualReturnMl: round.actual_return_ml,
    differenceMl: round.difference_ml,
    reconciliationStatus: round.reconciliation_status,
    issues,
  };
}

function missingRow(territory, date, assignment, issues) {
  return {
    territoryId: territory.id, territoryName: territory.name,
    linemanName: assignment?.lineman_name ?? null,
    linemanUsername: assignment?.lineman_username ?? null,
    submittedByName: null, submittedByOwner: false, date,
    roundId: null, displayState: 'missing', allocatedMl: null,
    totalUndeliveredMl: null, extraSalesMl: null, expectedReturnMl: null,
    actualReturnMl: null, differenceMl: null, reconciliationStatus: 'pending', issues,
  };
}

function sumKnown(rows, field) {
  if (!rows.length || rows.some(row => row[field] === null)) return null;
  return integer(rows.reduce((total, row) => total + row[field], 0));
}

export class OwnerReportService {
  constructor(db, user, scope, { clock = Date.now } = {}) {
    this.db = db;
    this.scope = new AccessPolicy(db).ownerBooth(user, scope.boothId, { historical: true });
    this.repository = new OwnerReportRepository(db, this.scope);
    this.roundService = new DailyRoundService(db, user, this.scope, { clock });
    this.clock = clock;
  }

  today() {
    return businessDate(this.clock(), config.businessTimeZone);
  }

  readDate(value) {
    const date = dateOnly(value);
    if (date > this.today()) throw invalid('Future dates are not available.');
    return date;
  }

  territoryFilter(value) {
    if (value === undefined) return null;
    const id = positiveId(value);
    if (!this.repository.territories(id).length) throw notFound();
    return id;
  }

  // Historical coverage uses saved rounds or dated assignment evidence. The schema
  // has no effective-dated territory activation history; current active status is
  // used for today's unassigned rows only, never to invent old missing days.
  coverage(from, to, territoryId, { includeMissing = true, includeDetails = false } = {}) {
    const rounds = this.repository.rounds(from, to, territoryId);
    const territories = this.repository.territories(territoryId);
    const assignments = this.repository.assignments(from, to, territoryId);
    const roundKeys = new Set(rounds.map(round => key(round.territory_id, round.delivery_date)));
    const rows = rounds.map(round => {
      const issues = [];
      if (!round.return_entered) issues.push({ code: 'RETURN_NOT_ENTERED', message: 'Actual return is not entered.' });
      if (round.expected_return_ml === null) issues.push({ code: 'CALCULATION_BLOCKED', message: 'Expected return is unavailable.' });
      return roundRow(round, issues);
    });
    if (includeMissing) {
      for (let date = from; date <= to; date = addDays(date, 1)) {
        for (const territory of territories) {
          if (roundKeys.has(key(territory.id, date))) continue;
          const applicable = assignments.filter(item => item.territory_id === territory.id &&
            item.effective_from <= date && (item.effective_to === null || item.effective_to >= date) &&
            (date !== this.today() || (territory.active && item.lineman_active)));
          const assignment = applicable.length === 1 ? applicable[0] : null;
          if (!assignment && !(includeDetails && date === this.today() && territory.active)) continue;
          const issues = assignment ? [] : [{ code: 'TERRITORY_UNASSIGNED', message: 'No deliveryman assigned.' }];
          const row = missingRow(territory, date, assignment, issues);
          if (includeDetails && assignment) {
            const preview = this.roundService.previewCustomers(territory.id, date);
            // This is a preview, not a submitted allocation or proof of delivery.
            row.allocatedMl = preview.every(customer => customer.regularPacketItems !== null)
              ? preview.reduce((sum, customer) => sum + customer.regularQuantityMl, 0) : null;
          }
          rows.push(row);
        }
      }
    }
    return rows.sort((a, b) => b.date.localeCompare(a.date) || a.territoryName.localeCompare(b.territoryName) || a.territoryId - b.territoryId);
  }

  reconciliation(query) {
    fields(query, [], ['date', 'from', 'to', 'territoryId', 'status']);
    const hasRange = query.from !== undefined || query.to !== undefined;
    if (hasRange && (query.date !== undefined || query.from === undefined || query.to === undefined)) {
      throw invalid('Supply one date or both range endpoints.');
    }
    const from = this.readDate(hasRange ? query.from : query.date ?? this.today());
    const to = this.readDate(hasRange ? query.to : from);
    if (from > to || to > addDays(from, 92)) throw invalid('Range must be at most 93 days.');
    if (query.status !== undefined && !statuses.includes(query.status)) throw invalid('Invalid reconciliation status.');
    const territoryId = this.territoryFilter(query.territoryId);
    return this.db.transaction(() => {
      const rows = this.coverage(from, to, territoryId, { includeMissing: !hasRange, includeDetails: !hasRange });
      return { items: rows.filter(row => query.status === undefined || row.displayState === query.status ||
        (['matched', 'mismatch', 'pending'].includes(query.status) && row.roundId !== null && row.reconciliationStatus === query.status)) };
    })();
  }

  absenceReport(query) {
    fields(query, [], ['collectionStart', 'referenceMonth', 'territoryId', 'customerId']);
    if ((query.collectionStart === undefined) === (query.referenceMonth === undefined)) {
      throw invalid('Choose a collection start or a reference month.');
    }
    const mapping = query.collectionStart !== undefined ? collectionMapping(query.collectionStart)
      : { collectionPeriod: null, referenceMonth: monthRange(query.referenceMonth) };
    const { start, end } = mapping.referenceMonth;
    if (start > this.today()) throw invalid('Future reference months are not available.');
    const territoryId = this.territoryFilter(query.territoryId);
    const customerId = query.customerId === undefined ? null : positiveId(query.customerId);
    return this.db.transaction(() => {
      if (customerId !== null && !this.repository.hasCustomer(customerId, start, end, territoryId)) throw notFound();
      const lastDay = end > this.today() ? this.today() : end;
      if (this.repository.hasInconsistentAbsenceTotals(start, lastDay, territoryId)) {
        throw rule('REPORT_INCONSISTENT', 'Submitted round totals do not match saved absence detail.');
      }
      const records = this.repository.absences(start, lastDay, territoryId, customerId);
      const groups = new Map();
      for (const record of records) {
        const { customerId, customerName, territoryName, ...absence } = record;
        const full = absence.type === 'full';
        if (!['full', 'partial'].includes(absence.type) || !Number.isSafeInteger(absence.undeliveredMl) ||
            absence.undeliveredMl <= 0 || (full ? absence.undeliveredMl !== absence.regularQuantityMl
              : absence.undeliveredMl >= absence.regularQuantityMl)) {
          throw rule('REPORT_INCONSISTENT', 'Saved absence detail is inconsistent.');
        }
        if (!groups.has(customerId)) groups.set(customerId, {
          customerId, customerName, territoryName, completeAbsenceDays: 0, partialAbsenceMl: 0, absences: [],
        });
        const row = groups.get(customerId);
        row.absences.push({ ...absence, territoryName });
        if (full) {
          row.completeAbsenceDays++;
        } else {
          row.partialAbsenceMl += absence.undeliveredMl;
        }
      }
      const rows = [...groups.values()];
      for (const row of rows) row.territoryName = [...new Set(row.absences.map(item => item.territoryName))].join(', ');
      const booth = this.db.prepare('SELECT id, name FROM booths WHERE workspace_id = ? AND id = ?')
        .get(this.scope.workspaceId, this.scope.boothId);
      const coverage = this.coverage(start, lastDay, territoryId);
      const warning = row => ({ territoryId: row.territoryId, date: row.date, state: row.displayState });
      return { ...mapping, booth: { id: this.scope.boothId, name: booth?.name ?? null }, rows, warnings: {
        unsubmittedDates: coverage.filter(row => ['missing', 'draft'].includes(row.displayState)).map(warning),
        reopenedDates: coverage.filter(row => row.displayState === 'reopened').map(warning),
      } };
    })();
  }

  integrity() {
    return runBoothIntegrityChecks(this.db, this.scope, { today: this.today() });
  }

  dashboard(query) {
    fields(query, [], ['date', 'referenceMonth', 'territoryId']);
    const date = this.readDate(query.date ?? this.today());
    const territoryId = this.territoryFilter(query.territoryId);
    const defaultMapping = collectionForDate(date);
    return this.db.transaction(() => {
      const rows = this.coverage(date, date, territoryId, { includeDetails: true });
      const submitted = rows.filter(row => row.displayState === 'submitted');
      const count = state => rows.filter(row => row.displayState === state).length;
      const summary = {
        activeTerritories: rows.length,
        submitted: submitted.length, draft: count('draft'), reopened: count('reopened'),
        missing: rows.filter(row => row.displayState === 'missing' && row.linemanName !== null).length,
        allocatedMl: sumKnown(submitted, 'allocatedMl'), undeliveredMl: sumKnown(submitted, 'totalUndeliveredMl'),
        extraSalesMl: sumKnown(submitted, 'extraSalesMl'), expectedReturnMl: sumKnown(submitted, 'expectedReturnMl'),
        actualReturnMl: sumKnown(submitted, 'actualReturnMl'), differenceMl: sumKnown(submitted, 'differenceMl'),
        matched: submitted.filter(row => row.reconciliationStatus === 'matched').length,
        mismatched: submitted.filter(row => row.reconciliationStatus === 'mismatch').length,
        pendingReturn: submitted.filter(row => row.reconciliationStatus === 'pending').length,
      };
      const attention = [];
      const add = (row, type, message) => attention.push({ type, territoryId: row.territoryId, message });
      for (const row of rows) {
        if (row.displayState === 'missing' && row.linemanName) add(row, 'missing', 'Submission missing.');
        if (row.displayState === 'draft' && date < this.today()) add(row, 'overdue_draft', 'Draft is overdue.');
        if (row.displayState === 'reopened') add(row, 'reopened', 'Awaiting owner confirmation.');
        if (row.displayState === 'submitted' && row.reconciliationStatus === 'mismatch') add(row, 'mismatch', 'Expected and actual return differ.');
        if (row.displayState === 'draft' && row.expectedReturnMl === null) add(row, 'blocked_calculation', 'Correct the draft calculation.');
        if (row.issues.some(item => item.code === 'TERRITORY_UNASSIGNED')) add(row, 'unassigned', 'No deliveryman assigned.');
      }
      const order = ['missing', 'overdue_draft', 'reopened', 'mismatch', 'blocked_calculation', 'unassigned'];
      attention.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
      const reportQuery = query.referenceMonth === undefined ? { collectionStart: defaultMapping.collectionPeriod.start }
        : { referenceMonth: query.referenceMonth };
      let absenceOverview = null;
      let monthlyError = null;
      try {
        const report = this.absenceReport({ ...reportQuery, ...(territoryId === null ? {} : { territoryId }) });
        absenceOverview = { referenceMonth: report.referenceMonth,
          completeAbsenceDays: report.rows.reduce((sum, row) => sum + row.completeAbsenceDays, 0),
          partialAbsenceMl: report.rows.reduce((sum, row) => sum + row.partialAbsenceMl, 0), customers: report.rows };
      } catch (error) {
        if (!(error instanceof AppError) || error.code === 'VALIDATION_ERROR' || error?.code === 'NOT_FOUND') throw error;
        monthlyError = {
          code: error?.details?.rule ?? error?.code ?? 'REPORT_UNAVAILABLE',
          ...(error?.details?.rule ? { errorCode: error.code, details: error.details } : {}),
          message: error?.message ?? 'Monthly absence overview is unavailable.',
        };
      }
      return { date, summary, territories: rows.map(row => ({ ...row, name: row.territoryName })), attention,
        absenceOverview, monthlyError };
    })();
  }
}

// Prevent spreadsheet formula execution from customer-controlled names in CSV.
function csvCell(value) {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^[\s\uFEFF]*[=+\-@\t\r\n]/.test(text)) text = "'" + text;
  return `"${text.replaceAll('"', '""')}"`;
}

export function reportCsv(report) {
  const columns = ['boothId', 'boothName', 'customerId', 'customerRef', 'customerName', 'territoryName', 'completeAbsenceDays', 'fullAbsenceMl', 'partialAbsenceMl', 'totalUndeliveredMl'];
  const boothId = report.booth?.id ?? '';
  const boothName = report.booth?.name ?? '';
  const lines = report.rows.map(row => {
    const fullAbsenceMl = row.absences.filter(absence => absence.type === 'full').reduce((sum, absence) => sum + absence.undeliveredMl, 0);
    const customerRef = `CUS-${String(row.customerId).padStart(4, '0')}`;
    return [boothId, boothName, row.customerId, customerRef, row.customerName, row.territoryName, row.completeAbsenceDays,
      fullAbsenceMl, row.partialAbsenceMl, fullAbsenceMl + row.partialAbsenceMl].map(csvCell).join(',');
  });
  return [columns.join(','), ...lines].join('\r\n') + '\r\n';
}
