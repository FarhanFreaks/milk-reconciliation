import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { boothApi, withQuery } from '../../lib/api.js';
import { useResource } from '../../lib/useResource.js';
import { assignedDeliveryman, formatMl, formatDifference, formatDate, previousReferenceMonth, statusLabel } from '../../lib/format.js';
import { Loading, LoadError, EmptyState, ErrorNotice } from '../../components/ui/States.jsx';
import Modal from '../../components/ui/Modal.jsx';
import Icon from '../../components/ui/Icon.jsx';
import { customerReference } from '../management/managementUtils.js';

function FilterFields({ values, onChange, territories, today }) {
  function set(name, value) { onChange({ ...values, [name]: value }); }
  return <div className="filter-fields">
    <label className="field">Business date<input type="date" required max={today} value={values.date}
      onChange={event => set('date', event.target.value)} /></label>
    <label className="field">Territory<select value={values.territoryId} onChange={event => set('territoryId', event.target.value)}>
      <option value="">All territories</option>{territories.map(territory => <option key={territory.id} value={territory.id}>{territory.name}</option>)}
    </select></label>
    <label className="field">Absence reference month<input type="month" max={today.slice(0, 7)} required
      value={values.referenceMonth} onChange={event => set('referenceMonth', event.target.value)} /></label>
  </div>;
}
function Filters({ values, onChange, territories, today, defaults }) {
  const [draft, setDraft] = useState(null);
  return <><div className="desktop-filters"><FilterFields values={values} onChange={onChange} territories={territories} today={today} /></div>
    <button className="mobile-filter" onClick={() => setDraft({ ...values })}><Icon name="filter" /> Filters</button>
    {draft && <Modal title="Filter dashboard" sheet onClose={() => setDraft(null)}>
      <form className="stack" onSubmit={event => { event.preventDefault(); onChange(draft); setDraft(null); }}>
        <FilterFields values={draft} onChange={setDraft} territories={territories} today={today} />
        <div className="actions"><button type="button" onClick={() => setDraft(defaults)}>Reset</button>
          <button type="submit" className="primary">Apply filters</button></div>
      </form></Modal>}</>;
}
function ComparisonBar({ label, value, maximum, actual }) {
  const ratio = value == null || maximum <= 0 ? 0 : value / maximum;
  return <div className="comparison-row"><div className="section-heading"><span>{label}</span><strong>{formatMl(value)}</strong></div>
    <div className="comparison-track" aria-hidden="true"><span className={actual ? 'actual-bar' : 'expected-bar'} style={{ transform: `scaleX(${ratio})` }} /></div></div>;
}
function Hero({ summary }) {
  const total = summary.activeTerritories;
  const maximum = Math.max(summary.expectedReturnMl ?? 0, summary.actualReturnMl ?? 0);
  const missingOrUnassigned = Math.max(0, total - summary.submitted - summary.draft - summary.reopened);
  const segments = [ ['Matched', summary.matched, '#C3DFEA'], ['Mismatch', summary.mismatched, '#4DB6D6'],
    ['Pending return', summary.pendingReturn, '#1E7EA0'], ['Draft', summary.draft, '#7295A6'],
    ['Reopened', summary.reopened, '#577D90'], ['Missing / unassigned', missingOrUnassigned, '#315365'] ];
  return <section className="arctic-hero" aria-label="Daily operations overview">
    <div className="hero-inner"><div className="coverage stack"><div className="section-heading"><h2>Round coverage</h2>
      <span>{total ? `${(summary.submitted / total * 100).toFixed(1)}%` : '—'}</span></div>
      <div><strong className="coverage-number">{summary.submitted} / {total}</strong><p className="hero-muted">Territories submitted</p></div>
      <div className="segments" aria-hidden="true">{segments.filter(([, count]) => count > 0).map(([label, count, color]) => <span key={label} style={{ flex: count, background: color }} />)}</div>
      <div className="coverage-legend">{segments.filter(([, count]) => count > 0).map(([label, count, color]) => <span key={label}><i style={{ background: color }} />{count} {label}</span>)}</div>
      <p className="hero-muted small">Missing, draft and reopened rounds are not included in submitted totals.</p></div>
      <div className="hero-inset stack"><h3>Milk return comparison</h3>
        <ComparisonBar label="Expected return" value={summary.expectedReturnMl} maximum={maximum} />
        <ComparisonBar label="Actual return" value={summary.actualReturnMl} maximum={maximum} actual />
        <div className="hero-difference"><span>Difference</span><strong>{formatDifference(summary.differenceMl)}</strong></div>
      </div></div>
    <div className="hero-strip">{[['Allocated', summary.allocatedMl], ['Undelivered', summary.undeliveredMl], ['Extra sold', summary.extraSalesMl]].map(([label, value]) => <div key={label}><span>{label}</span><strong>{formatMl(value)}</strong></div>)}</div>
  </section>;
}
function Attention({ items, rows, boothId, date }) {
  return <section className="surface flush"><div className="section-heading section-padding"><div><h2>Needs attention</h2><p className="muted small">{items.length} items</p></div>
    <Link className="text-link" to={`/owner/booths/${boothId}/reconciliation?date=${date}`}>Open reconciliation <Icon name="arrow" /></Link></div>
    {!items.length && <p className="section-padding muted">No outstanding issues for this view.</p>}
    {items.map((item, index) => <div className="attention-row" key={`${item.territoryId}-${item.type}-${index}`}><Icon name="alert" />
      <div><strong>{rows.find(row => row.territoryId === item.territoryId)?.territoryName}</strong><p className="muted">{item.message}</p></div>
      <Link className="text-link" aria-label={`Open reconciliation for territory ${item.territoryId}`} to={`/owner/booths/${boothId}/reconciliation?date=${date}&territoryId=${item.territoryId}`}><Icon name="arrow" /></Link></div>)}
  </section>;
}
const quantityColumns = [['Allocated','allocatedMl'], ['Undelivered','totalUndeliveredMl'], ['Extra','extraSalesMl'], ['Expected','expectedReturnMl'], ['Actual','actualReturnMl'], ['Difference','differenceMl']];
function Ledger({ rows }) {
  const [filter, setFilter] = useState('all');
  const filtered = rows.filter(row => filter === 'all' || (filter === 'submitted' ? row.displayState === 'submitted' : row.displayState !== 'submitted' || row.reconciliationStatus !== 'matched'));
  function quantity(row, field) { return field === 'differenceMl' ? formatDifference(row[field]) : formatMl(row[field]); }
  return <section className="surface flush"><div className="section-heading section-padding"><div><h2>Territory status</h2><p className="muted small">Table filter affects this ledger only.</p></div>
    <div className="segmented" role="group" aria-label="Filter territory status">{[['all','All'],['attention','Attention'],['submitted','Submitted']].map(([value,label]) => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div></div>
    {!filtered.length && <p className="section-padding muted">No matching territory records.</p>}
    <div className="desktop-ledger table-scroll"><table><thead><tr><th>Territory / Deliveryman</th><th>Round</th>{quantityColumns.map(([label]) => <th key={label} className="number">{label}</th>)}<th>Reconciliation</th></tr></thead>
      <tbody>{filtered.map(row => <tr key={row.territoryId}><td><strong>{row.territoryName}</strong><small>{assignedDeliveryman(row)}</small></td><td><span className={`status ${row.displayState}`}>{statusLabel(row.displayState)}</span></td>
        {quantityColumns.map(([, field]) => <td key={field} className="number">{quantity(row,field)}</td>)}<td><span className={`status ${row.reconciliationStatus}`}>{row.displayState === 'submitted' ? statusLabel(row.reconciliationStatus) : '—'}</span></td></tr>)}</tbody></table></div>
    <div className="mobile-ledger">{filtered.map(row => <details key={row.territoryId} className="ledger-item"><summary><div><strong>{row.territoryName}</strong><p className="muted">{assignedDeliveryman(row)}</p></div><span className={`status ${row.displayState}`}>{statusLabel(row.displayState)}</span><Icon name="chevron" /></summary>
      <dl className="quantity-grid">{quantityColumns.map(([label, field]) => <div key={field}><dt>{label}</dt><dd>{quantity(row,field)}</dd></div>)}<div><dt>Reconciliation</dt><dd>{row.displayState === 'submitted' ? statusLabel(row.reconciliationStatus) : '—'}</dd></div></dl></details>)}</div>
    <p className="section-padding muted small">— indicates unavailable values. Missing-round allocation is a preview, not part of submitted totals.</p></section>;
}
function MonthlyOverview({ overview, boothId, territoryId }) {
  const month = overview.referenceMonth.start.slice(0, 7);
  return <section className="surface stack"><div className="section-heading"><div><h2>Monthly absence overview</h2><p className="muted">{formatDate(overview.referenceMonth.start)} – {formatDate(overview.referenceMonth.end)}</p></div>
    <Link className="text-link" to={withQuery(`/owner/booths/${boothId}/report`, { referenceMonth: month, territoryId })}>Monthly report <Icon name="arrow" /></Link></div>
    <div className="overview-metrics"><div><span>Complete absence days</span><strong>{overview.completeAbsenceDays}</strong></div><div><span>Partial absence milk</span><strong>{formatMl(overview.partialAbsenceMl)}</strong></div><div><span>Affected customers</span><strong>{overview.customers.length}</strong></div></div>
    {!overview.customers.length && <p className="muted">No submitted absence records for this reference month.</p>}
    {overview.customers.map(customer => <details className="ledger-item" key={customer.customerId}><summary><div><strong>{customer.customerName}</strong><p className="muted">{customerReference(customer.customerId)} · {customer.territoryName}</p></div><span>{customer.completeAbsenceDays} days · {formatMl(customer.partialAbsenceMl)} partial</span><Icon name="chevron" /></summary>
      <div className="stack absence-detail">{customer.absences.map((absence, index) => <div key={index} className="section-heading"><span>{formatDate(absence.date || absence.deliveryDate)} · {absence.type}</span><strong>{formatMl(absence.undeliveredMl)}</strong></div>)}</div></details>)}
  </section>;
}
export default function Dashboard({ booth }) {
  const { businessDate } = useAuth();
  const defaults = { date: businessDate, territoryId: '', referenceMonth: previousReferenceMonth(businessDate) };
  const [filters, setFilters] = useState(defaults);
  const [revision, setRevision] = useState(0);
  const territoryResource = useResource(withQuery(boothApi(booth.id, 'territories'), { includeInactive: true }), revision);
  const url = filters.date && filters.date <= businessDate && filters.referenceMonth && filters.referenceMonth <= businessDate.slice(0, 7) ? withQuery(boothApi(booth.id, 'dashboard'), filters) : null;
  const { data, error, loading } = useResource(url, revision);
  const territories = territoryResource.data?.items || (data?.territories || []).map(row => ({ id: row.territoryId, name: row.territoryName }));
  function update(values) {
    if (values.date !== filters.date && values.referenceMonth === filters.referenceMonth && values.date) values = { ...values, referenceMonth: previousReferenceMonth(values.date) };
    setFilters(values);
  }
  return <main className="page stack"><div className="section-heading"><div><h1>Dashboard</h1><p className="muted">{formatDate(filters.date)} · {filters.territoryId ? territories.find(item => String(item.id) === filters.territoryId)?.name || 'Selected territory' : 'All territories'}</p></div>
    <button onClick={() => { setFilters(defaults); setRevision(value => value + 1); }}><Icon name="refresh" /> Reset view</button></div>
    <Filters values={filters} onChange={update} territories={territories} today={businessDate} defaults={defaults} />
    {!booth.active && <p className="notice">Inactive booth · historical records only.</p>}
    {territoryResource.error && <LoadError error={territoryResource.error} retry={() => setRevision(value => value + 1)} />}
    {!url && <p className="notice">Select a business date and reference month.</p>}
    {loading && <Loading label="Loading dashboard…" />}{error && <LoadError error={error} retry={() => setRevision(value => value + 1)} />}
    {data && <>{data.territories.length === 0 ? <EmptyState title="No active territories"><p className="muted">No delivery territories for this business date.</p></EmptyState> : <>
      <Hero summary={data.summary} /><Attention items={data.attention} rows={data.territories} boothId={booth.id} date={filters.date} /><Ledger rows={data.territories} /></>}
      {data.absenceOverview ? <MonthlyOverview overview={data.absenceOverview} boothId={booth.id} territoryId={filters.territoryId} /> :
        data.monthlyError && <section className="surface stack"><h2>Monthly absence overview</h2><ErrorNotice error={data.monthlyError} /><button type="button" onClick={() => setRevision(value => value + 1)}>Retry</button></section>}</>}
  </main>;
}
