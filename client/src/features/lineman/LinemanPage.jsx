import { useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { useResource } from '../../lib/useResource.js';
import { formatDate, formatMl, formatDifference, statusLabel } from '../../lib/format.js';
import { withQuery } from '../../lib/api.js';
import { Loading, LoadError, EmptyState } from '../../components/ui/States.jsx';
import { customerReference } from '../management/managementUtils.js';

function AssignedTerritory({ territory, date, revision, retry }) {
  const { data, loading, error } = useResource(withQuery('/daily-rounds', {
    territoryId: territory.territoryId, date,
  }), revision);
  const known = data?.customers.every(customer => customer.regularQuantityMl !== null && customer.regularPacketItems !== null);
  const allocation = data?.round ? data.round.allocatedMl : known ? data.customers.reduce((sum, customer) => sum + customer.regularQuantityMl, 0) : null;
  const roundPath = `/lineman/round/${territory.territoryId}/${date}`;
  return <section className="arctic-hero"><div className="hero-inner single"><div className="stack">
    <span className="hero-muted">Today's assigned territory</span><h2 className="territory-title">{territory.name}</h2>
    <span className="role-chip">{statusLabel(territory.roundState)}</span>
    {loading && <p role="status">Loading today's allocation…</p>}
    {error && <LoadError error={error} retry={retry} />}
    {data && <><div className="hero-inset overview-metrics"><div><span>Daily allocation{data.round ? '' : ' · Preview'}</span><strong>{formatMl(allocation)}</strong></div><div><span>{data.round?.quantityMode === 'legacy' ? 'Known roster records' : 'Eligible customers'}</span><strong>{data.customers.length}</strong></div></div>
      <details className="ledger-item"><summary>View customers <span aria-hidden="true">⌄</span></summary><div className="stack">{data.customers.map(customer => <div className="section-heading" key={customer.customerId}><span>{customer.name} · {customerReference(customer.customerId)}</span><strong>{formatMl(customer.regularQuantityMl)}</strong></div>)}</div></details>
      {data.issues.filter(issue => issue.code !== 'RETURN_NOT_ENTERED').map(issue => <p className="hero-muted" key={issue.code}>{issue.message}</p>)}
      <Link className="button" to={`${roundPath}/absences`}>Open round</Link></>}
  </div></div></section>;
}
export function LinemanHome() {
  const { businessDate, user } = useAuth();
  const outlet = useOutletContext();
  const [revision, setRevision] = useState(0);
  const { data, error, loading } = outlet.territoryResource;
  const recent = useResource(withQuery('/lineman/rounds', { from: minusDays(businessDate, 30), to: businessDate }), revision);
  const retry = () => { outlet.reloadTerritories(); setRevision(value => value + 1); };
  return <main className="page narrow stack"><div><h1>Hello, {user.displayName}</h1><p className="muted">Server business date · {formatDate(businessDate)}</p></div>
    {loading && <Loading label="Loading your territory…" />}{error && <LoadError error={error} retry={retry} />}
    {data && (data.items.length ? data.items.map(territory => <AssignedTerritory key={territory.territoryId} territory={territory} date={businessDate} revision={revision} retry={retry} />) :
      <EmptyState title="No territory assigned"><p>Contact the owner to arrange your delivery territory. No round can be started.</p></EmptyState>)}
    <section className="surface stack"><div className="section-heading"><h2>Recent rounds</h2><Link className="text-link" to="/lineman/history">View all →</Link></div>
      {recent.loading && <p role="status">Loading recent rounds…</p>}{recent.error && <LoadError error={recent.error} retry={retry} />}
      {recent.data && (!recent.data.items.length ? <p className="muted">No recent rounds.</p> : recent.data.items.slice(0, 3).map(round => <div className="booth-row" key={round.roundId}><div><strong>{formatDate(round.deliveryDate)}</strong><p className="muted">{round.territoryName}</p></div><span className={`status ${round.status}`}>{statusLabel(round.status)}</span></div>))}
    </section>
  </main>;
}
function minusDays(date, count) {
  const value = new Date(`${date}T12:00:00Z`); value.setUTCDate(value.getUTCDate() - count); return value.toISOString().slice(0, 10);
}
export function LinemanHistory() {
  const { businessDate } = useAuth();
  const [from, setFrom] = useState(minusDays(businessDate, 30));
  const [to, setTo] = useState(businessDate);
  const [revision, setRevision] = useState(0);
  const valid = from && to && from <= to && from >= minusDays(businessDate, 92) && to <= businessDate;
  const { data, error, loading } = useResource(valid ? withQuery('/lineman/rounds', { from, to }) : null, revision);
  return <main className="page narrow stack"><div><h1>Delivery history</h1><p className="muted">Your own delivery rounds</p></div>
    <div className="filter-fields"><label className="field">From<input type="date" min={minusDays(businessDate, 92)} max={to || businessDate} value={from} onChange={event => setFrom(event.target.value)} /></label>
      <label className="field">To<input type="date" min={from} max={businessDate} value={to} onChange={event => setTo(event.target.value)} /></label></div>
    {!valid && <p className="notice">Select a valid date range within the last 93 days.</p>}
    {loading && <Loading />}{error && <LoadError error={error} retry={() => setRevision(value => value + 1)} />}
    {data && (!data.items.length ? <EmptyState title="No records"><p>No rounds for the selected dates.</p></EmptyState> : <section className="surface flush">{data.items.map(round => <details key={round.roundId} className="ledger-item"><summary>
      <div><strong>{formatDate(round.deliveryDate)}</strong><p className="muted">{round.territoryName}</p></div><span className={`status ${round.status}`}>{statusLabel(round.status)}</span><span aria-hidden="true">⌄</span></summary>
      <dl className="quantity-grid"><div><dt>Undelivered</dt><dd>{formatMl(round.totalUndeliveredMl)}</dd></div><div><dt>Extra sales</dt><dd>{formatMl(round.extraSalesMl)}</dd></div><div><dt>Actual return</dt><dd>{formatMl(round.actualReturnMl)}</dd></div><div><dt>Difference</dt><dd>{formatDifference(round.differenceMl)}</dd></div><div><dt>Reconciliation</dt><dd>{statusLabel(round.reconciliationStatus)}</dd></div></dl>
      {Boolean(round.submittedByOwner) && <p className="section-padding muted">Submitted by owner</p>}<Link className="button" to={`/lineman/round/${round.territoryId}/${round.deliveryDate}/review`}>View round</Link></details>)}</section>)}
  </main>;
}
