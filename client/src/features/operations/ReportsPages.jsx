import { useState } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import { actorHeaders, boothApi, withQuery } from '../../lib/api.js';
import { useResource } from '../../lib/useResource.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { assignedDeliveryman, formatDate, formatMl, formatDifference, statusLabel, previousReferenceMonth } from '../../lib/format.js';
import { Loading, LoadError, EmptyState, ErrorNotice } from '../../components/ui/States.jsx';
import Modal from '../../components/ui/Modal.jsx';
import { quantityFields } from './RoundFields.jsx';
import { reportFilters } from './roundUtils.js';
import { customerReference } from '../management/managementUtils.js';

function FilterPanel({ filters, onApply, children }) {
  const [draft, setDraft] = useState(null);
  return <><section className="desktop-filters surface"><form className="management-filters" onSubmit={event => event.preventDefault()}>{children(filters, onApply)}</form></section>
    <button className="mobile-filters" onClick={() => setDraft({ ...filters })}>Filters</button>
    {draft && <Modal title="Report filters" sheet onClose={() => setDraft(null)}><form className="stack" onSubmit={event => { event.preventDefault(); onApply(draft); setDraft(null); }}>{children(draft, setDraft)}<button className="primary">Apply filters</button></form></Modal>}
  </>;
}
function TerritoryFilter({ value, change, territories }) {
  return <label className="field">Territory<select value={value} onChange={event => change(event.target.value)}><option value="">All territories</option>{territories.map(territory => <option key={territory.id} value={territory.id}>{territory.name}</option>)}</select></label>;
}
function useTerritories(booth, revision) {
  return useResource(withQuery(boothApi(booth.id, 'territories'), { includeInactive: true }), revision);
}
function DateFields({ values, change, today, territories }) {
  const set = (name, value) => change({ ...values, [name]: value });
  return <><label className="field">View<select value={values.mode} onChange={event => set('mode', event.target.value)}><option value="day">Business date</option><option value="range">Date range</option></select></label>
    {values.mode === 'day' ? <label className="field">Business date<input type="date" required max={today} value={values.date} onChange={event => set('date', event.target.value)} /></label> : <><label className="field">From<input type="date" required max={today} value={values.from} onChange={event => set('from', event.target.value)} /></label><label className="field">To<input type="date" required min={values.from} max={today} value={values.to} onChange={event => set('to', event.target.value)} /></label></>}
    <TerritoryFilter value={values.territoryId} change={value => set('territoryId', value)} territories={territories} />
    <label className="field">Status<select value={values.status} onChange={event => set('status', event.target.value)}><option value="">All statuses</option>{['submitted', 'matched', 'mismatch', 'missing', 'draft', 'reopened', 'pending'].map(status => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></label></>;
}
function submissionLabel(row) {
  return (row.submittedByOwner ? 'Submitted by owner: ' : 'Submitted by: ') + row.submittedByName;
}

function RoundAction({ row, booth, today }) {
  const base = `/owner/booths/${booth.id}`;
  if (booth.active && row.date === today && ['missing', 'draft'].includes(row.displayState) && row.linemanName) return <Link className="button" to={`${base}/round/${row.territoryId}/${row.date}/absences`}>{row.roundId ? 'Continue round' : 'Enter round'}</Link>;
  if (row.roundId) return <Link className="button" to={`${base}/reconciliation/${row.roundId}/correct`}>{row.displayState === 'reopened' && booth.active ? 'Correct round' : 'View round'}</Link>;
  return <span className="muted">No saved round</span>;
}
export function ReconciliationPage() {
  const booth = useOutletContext();
  const { businessDate } = useAuth();
  const [query] = useSearchParams();
  const date = query.get('date') || businessDate;
  const [filters, setFilters] = useState({ mode: 'day', date, from: date, to: date, territoryId: query.get('territoryId') || '', status: '' });
  const [revision, setRevision] = useState(0);
  const retry = () => setRevision(value => value + 1);
  const territoryResource = useTerritories(booth, revision);
  const valid = filters.mode === 'day' ? Boolean(filters.date && filters.date <= businessDate) : Boolean(filters.from && filters.to && filters.from <= filters.to && filters.to <= businessDate && (Date.parse(filters.to) - Date.parse(filters.from)) / 86400000 <= 92);
  const url = valid ? withQuery(boothApi(booth.id, 'reconciliation'), { ...(filters.mode === 'day' ? { date: filters.date } : { from: filters.from, to: filters.to }), territoryId: filters.territoryId, status: filters.status }) : null;
  const resource = useResource(url, revision);
  const territories = territoryResource.data?.items || [...new Map((resource.data?.items || []).map(row => [row.territoryId, { id: row.territoryId, name: row.territoryName }])).values()];
  return <main className="page stack operations-page"><div className="section-heading"><div><h1>Daily reconciliation</h1><p className="muted">{booth.name} · Saved daily rounds and coverage</p></div><button onClick={retry}>Refresh</button></div>
    <FilterPanel filters={filters} onApply={setFilters}>{(values, change) => <DateFields values={values} change={change} today={businessDate} territories={territories} />}</FilterPanel>
    {!valid && <p className="notice">Choose a valid date or range of at most 93 days.</p>}
    {territoryResource.error && <ErrorNotice error={territoryResource.error} />}
    {resource.loading && <Loading />}{resource.error && <LoadError error={resource.error} retry={retry} />}
    {resource.data && (!resource.data.items.length ? <EmptyState title="No matching rounds" /> : <section className="surface stack"><p className="muted small">Missing allocation is a preview. Date-range view lists saved rounds only.</p><div className="desktop-ledger table-scroll"><table><thead><tr><th>Date / territory</th><th>Deliveryman</th><th>Round</th>{quantityFields.map(([label, field]) => <th key={field}>{label}</th>)}<th>Reconciliation</th><th>Action</th></tr></thead><tbody>{resource.data.items.map(row => <tr key={`${row.territoryId}:${row.date}`}><td><strong>{row.territoryName}</strong><small>{formatDate(row.date)}</small></td><td>{assignedDeliveryman(row)}{row.submittedByName && <small>{submissionLabel(row)}</small>}</td><td>{statusLabel(row.displayState)}</td>{quantityFields.map(([, field]) => <td key={field}>{field === 'differenceMl' ? formatDifference(row[field]) : formatMl(row[field])}</td>)}<td>{row.displayState === 'submitted' ? statusLabel(row.reconciliationStatus) : '—'}</td><td><RoundAction row={row} booth={booth} today={businessDate} /></td></tr>)}</tbody></table></div>
      <div className="mobile-ledger">{resource.data.items.map(row => <details className="ledger-item" key={`${row.territoryId}:${row.date}`}><summary><div><strong>{row.territoryName}</strong><p className="muted">{formatDate(row.date)} · {assignedDeliveryman(row)}{row.submittedByName && ' · ' + submissionLabel(row)}</p></div><span className={`status ${row.displayState}`}>{statusLabel(row.displayState)}</span></summary><dl className="quantity-grid">{quantityFields.map(([label, field]) => <div key={field}><dt>{label}</dt><dd>{field === 'differenceMl' ? formatDifference(row[field]) : formatMl(row[field])}</dd></div>)}</dl><p>{row.displayState === 'submitted' ? statusLabel(row.reconciliationStatus) : 'Not submitted'}</p><RoundAction row={row} booth={booth} today={businessDate} /></details>)}</div></section>)}
  </main>;
}
function parseCustomerFilter(value) {
  const trimmed = (value || '').trim();
  if (!trimmed) return '';
  const match = /^(?:CUS-)?(\d+)$/i.exec(trimmed);
  return match ? String(Number(match[1])) : null;
}
function ReportFields({ values, change, today, territories }) {
  const set = (name, value) => change({ ...values, [name]: value });
  return <><label className="field">Period type<select value={values.mode} onChange={event => set('mode', event.target.value)}><option value="reference">Reference month</option><option value="collection">Collection period (16–15)</option></select></label><label className="field">{values.mode === 'collection' ? 'Collection starting month' : 'Reference month'}<input type="month" required max={values.mode === 'reference' ? today.slice(0, 7) : undefined} value={values.month} onChange={event => set('month', event.target.value)} /></label><TerritoryFilter value={values.territoryId} change={value => set('territoryId', value)} territories={territories} /><label className="field">Customer ID or reference (optional)<input type="text" placeholder="e.g. CUS-0001 or 1" value={values.customerId} onChange={event => set('customerId', event.target.value)} /></label></>;
}
export function MonthlyReportPage() {
  const booth = useOutletContext();
  const { businessDate, handleApiError } = useAuth();
  const [query] = useSearchParams();
  const [filters, setFilters] = useState({ mode: 'reference', month: query.get('referenceMonth') || previousReferenceMonth(businessDate), territoryId: query.get('territoryId') || '', customerId: query.get('customerId') || '' });
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState('');
  const [exportError, setExportError] = useState(null);
  const [exporting, setExporting] = useState(false);
  const retry = () => setRevision(value => value + 1);
  const territories = useTerritories(booth, revision);
  const parsedCustomerId = parseCustomerFilter(filters.customerId);
  const valid = Boolean(filters.month && /^\d{4}-\d{2}$/.test(filters.month) && (parsedCustomerId === '' || (parsedCustomerId !== null && Number.isSafeInteger(Number(parsedCustomerId)) && Number(parsedCustomerId) > 0)));
  const params = reportFilters(filters.mode, filters.month, filters.territoryId, parsedCustomerId || '');
  const resource = useResource(valid ? withQuery(boothApi(booth.id, 'reports/absences'), params) : null, revision);
  const report = resource.data;
  const q = search.trim().toLowerCase();
  const customers = (report?.rows || []).map(row => {
    const fullAbsenceMl = row.absences.reduce((sum, day) => sum + (day.type === 'full' ? day.undeliveredMl : 0), 0);
    return { ...row, fullAbsenceMl, totalUndeliveredMl: fullAbsenceMl + row.partialAbsenceMl };
  });
  const rows = customers.filter(row => !q || `${row.customerName} ${row.customerId} ${customerReference(row.customerId)}`.toLowerCase().includes(q));
  const territoryOptions = territories.data?.items || [];
  function sumMetrics(list) {
    const completeDays = list.reduce((sum, row) => sum + row.completeAbsenceDays, 0);
    const fullMl = list.reduce((sum, row) => sum + row.fullAbsenceMl, 0);
    const partialMl = list.reduce((sum, row) => sum + row.partialAbsenceMl, 0);
    const totalMl = list.reduce((sum, row) => sum + row.totalUndeliveredMl, 0);
    return { completeDays, fullMl, partialMl, totalMl };
  }
  const screenTotals = report ? sumMetrics(customers) : null;
  const printTotals = report ? sumMetrics(rows) : null;
  async function exportCsv() {
    setExporting(true); setExportError(null);
    try {
      const response = await fetch(`/api${withQuery(boothApi(booth.id, 'reports/absences/export'), params)}`, { credentials: 'same-origin', cache: 'no-store', headers: actorHeaders() });
      if (!response.ok) { const body = await response.json().catch(() => ({})); throw Object.assign(new Error(body.error?.message || 'CSV export failed.'), { status: response.status, code: body.error?.code }); }
      const disposition = response.headers.get('Content-Disposition') || '';
      const serverName = /filename="?([^";\n]+)"?/i.exec(disposition)?.[1];
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a'); link.href = url; link.download = serverName || `absences-booth-${booth.id}-${report.referenceMonth.start.slice(0, 7)}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { handleApiError(error); setExportError(error); }
    finally { setExporting(false); }
  }
  return <main className="page stack operations-page"><div className="section-heading"><div><h1>Monthly absence report</h1><p className="muted">{booth.name} · Manual collection reference</p></div><div className="actions no-print"><button disabled={!report} onClick={() => window.print()}>Print</button><button disabled={!report || exporting} onClick={exportCsv}>{exporting ? 'Exporting…' : 'Export CSV'}</button><button onClick={retry}>Refresh</button></div></div>
    <FilterPanel filters={filters} onApply={setFilters}>{(values, change) => <ReportFields values={values} change={change} today={businessDate} territories={territoryOptions} />}</FilterPanel>
    {!valid && <p className="notice">Select a valid month and optional customer reference.</p>}{territories.error && <ErrorNotice error={territories.error} />}<ErrorNotice error={exportError} />
    {resource.loading && <Loading />}{resource.error && <LoadError error={resource.error} retry={retry} />}
    {report && <><section className="surface stack no-print"><h2>{formatDate(report.referenceMonth.start)} – {formatDate(report.referenceMonth.end)}</h2>{report.collectionPeriod && <p>Collection: {formatDate(report.collectionPeriod.start)} – {formatDate(report.collectionPeriod.end)}</p>}
      <div className="overview-metrics"><div><span>Complete absence days</span><strong>{screenTotals.completeDays}</strong></div><div><span>Full absence milk</span><strong>{formatMl(screenTotals.fullMl)}</strong></div><div><span>Partial absence milk</span><strong>{formatMl(screenTotals.partialMl)}</strong></div><div><span>Combined undelivered</span><strong>{formatMl(screenTotals.totalMl)}</strong></div><div><span>Affected customers</span><strong>{report.rows.length}</strong></div></div>
      {(report.warnings.unsubmittedDates.length > 0 || report.warnings.reopenedDates.length > 0) && <details className="notice"><summary>Coverage warning: {report.warnings.unsubmittedDates.length} unsubmitted and {report.warnings.reopenedDates.length} reopened territory-days excluded.</summary>{[...report.warnings.unsubmittedDates, ...report.warnings.reopenedDates].map(row => <p key={`${row.territoryId}:${row.date}`}>{formatDate(row.date)} · Territory #{row.territoryId} · {statusLabel(row.state)}</p>)}</details>}
      <p className="muted small">Only submitted absence records are included. No billing calculation.</p></section>
      <label className="field no-print">Find customer in report<input value={search} onChange={event => setSearch(event.target.value)} placeholder="Name or CUS-0001" /></label><p className="muted small no-print">Search filters displayed rows and printed output. CSV contains all rows for the selected report filters.</p>
      {!rows.length ? <EmptyState title="No absence records found" /> : <section className="surface flush no-print">{rows.map(row => <details className="ledger-item" key={row.customerId}><summary><div><strong>{row.customerName}</strong><p className="muted">{customerReference(row.customerId)} · {row.territoryName}</p></div><span>{row.completeAbsenceDays} full days · {formatMl(row.fullAbsenceMl)} full · {formatMl(row.partialAbsenceMl)} partial · {formatMl(row.totalUndeliveredMl)} combined</span></summary><div className="stack absence-detail">{row.absences.map((absence, index) => <div className="section-heading" key={index}><div>{formatDate(absence.date)} · {absence.type}<p className="muted small">{absence.territoryName} · Regular {formatMl(absence.regularQuantityMl)}</p></div><strong>{formatMl(absence.undeliveredMl)}</strong></div>)}</div></details>)}</section>}<section className="print-report"><h2>{booth.name} · Monthly absence report</h2><p>{formatDate(report.referenceMonth.start)} – {formatDate(report.referenceMonth.end)}{q ? ` · Filtered: ${search.trim()}` : ''}</p><p>Complete days: {printTotals.completeDays} · Full: {formatMl(printTotals.fullMl)} · Partial: {formatMl(printTotals.partialMl)} · Combined: {formatMl(printTotals.totalMl)} · Customers: {rows.length}</p><table><thead><tr><th>Customer / territory</th><th>Date</th><th>Absence</th><th>Regular</th><th>Undelivered</th></tr></thead><tbody>{rows.flatMap(row => row.absences.map((absence, index) => <tr key={`${row.customerId}:${index}`}><td>{row.customerName} ({customerReference(row.customerId)})<small>{absence.territoryName}</small></td><td>{formatDate(absence.date)}</td><td>{absence.type}</td><td>{formatMl(absence.regularQuantityMl)}</td><td>{formatMl(absence.undeliveredMl)}</td></tr>))}</tbody></table></section></>}
  </main>;
}
