import { useState } from 'react';
import { formatMl, formatDifference, statusLabel } from '../../lib/format.js';
import { countsFromPackets, selections, volumeOf } from './roundUtils.js';
import { PacketSummary } from '../management/ManagementUI.jsx';
import { customerReference } from '../management/managementUtils.js';

export function PacketCounts({ packets, counts, onChange, showLimit = true }) {
  return <div className="stack">{packets.map(packet => <label className="packet-choice" key={packet.presetId}>
    <span>{packet.productName} · {packet.unitVolumeMl} ml
      {showLimit && <small className="muted packet-limit">Available: {packet.quantityCount}</small>}</span>
    <input type="number" min="0" max={packet.quantityCount} step="1" inputMode="numeric"
      aria-label={`${packet.productName} ${packet.unitVolumeMl} ml count`}
      value={counts[packet.presetId] ?? ''} placeholder="0"
      onChange={event => onChange({ ...counts, [packet.presetId]: event.target.value })} />
    {!showLimit && <small>{formatMl((Number(counts[packet.presetId]) || 0) * packet.unitVolumeMl)}</small>}
  </label>)}</div>;
}

export function AbsenceFields({ customers, counts, onChange }) {
  const [search, setSearch] = useState('');
  const [subset, setSubset] = useState('all');
  const [expanded, setExpanded] = useState(null);
  const q = search.trim().toLowerCase();
  const visible = customers.filter(customer => {
    const ref = customerReference(customer.customerId).toLowerCase();
    const matchesSearch = !q || customer.name.toLowerCase().includes(q) || ref.includes(q);
    if (!matchesSearch) return false;
    if (subset === 'absent') {
      const selected = counts[customer.customerId] || {};
      return Object.values(selected).some(value => Number(value) > 0);
    }
    return true;
  });
  return <section className="stack"><div><h2>Customer absences</h2><p className="muted">Unmarked customers are provisional until submission. Record only undelivered packets.</p></div>
    <div className="actions"><label className="field" style={{ flex: 1 }}>Search customers<input type="search" placeholder="Name or CUS-0001" value={search} onChange={event => setSearch(event.target.value)} /></label>
      {search && <button type="button" onClick={() => setSearch('')}>Clear</button>}</div>
    <div className="segmented" role="group" aria-label="Filter customers">{[['all', `All (${customers.length})`], ['absent', 'Absent only']].map(([value, label]) => <button type="button" key={value} aria-pressed={subset === value} onClick={() => setSubset(value)}>{label}</button>)}</div>
    {!visible.length && <p className="muted">No matching customers.</p>}
    {visible.map(customer => {
      const packets = customer.regularPacketItems || [];
      const selected = counts[customer.customerId] || {};
      let amount = null;
      try { amount = volumeOf(selections(selected, packets), packets); } catch { /* Show invalid input. */ }
      const update = value => onChange({ ...counts, [customer.customerId]: value });
      return <article className="round-customer" key={customer.customerId}>
        <div className="section-heading"><div><strong>{customer.name}</strong><p className="muted small">{customerReference(customer.customerId)} · Regular: {formatMl(customer.regularQuantityMl)}</p></div>
          <span className="status">{amount === null ? 'Check counts' : amount === 0 ? 'Unmarked (provisional)' : amount === customer.regularQuantityMl ? 'Full absence' : 'Partial absence'}</span></div>
        <PacketSummary packets={packets} />
        <div className="actions"><button type="button" onClick={() => { update(countsFromPackets(packets)); setExpanded(null); }}>Full</button>
          <button type="button" onClick={() => setExpanded(expanded === customer.customerId ? null : customer.customerId)}>Partial / Edit</button>
          <button type="button" onClick={() => { update({}); setExpanded(null); }}>Clear</button></div>
        {expanded === customer.customerId && <PacketCounts packets={packets} counts={selected} onChange={update} />}
        {amount !== 0 && <p>Undelivered: <strong>{formatMl(amount)}</strong></p>}
      </article>;
    })}
  </section>;
}

export function ReturnFields({ expectedMl, options, counts, onChange, entered, setEntered }) {
  let actualMl = null;
  try { actualMl = volumeOf(selections(counts, options), options); } catch { /* Keep invalid input editable. */ }
  return <section className="stack"><div><h2>Actual return</h2><p className="muted">Record physical returned packets independently of the expected return.</p></div>
    <PacketCounts packets={options} counts={counts} onChange={value => { onChange(value); setEntered(false); }} showLimit={false} />
    {!options.length && <p className="muted">No eligible return presets.</p>}
    <p aria-live="polite">Actual return: <strong>{formatMl(actualMl)}</strong>
      {expectedMl != null && actualMl != null && <> · Difference: {formatDifference(actualMl - expectedMl)}</>}
    </p>
    <button type="button" onClick={() => { onChange({}); setEntered(true); }}>No milk returned</button>
    <label className="check-field"><input type="checkbox" checked={entered} onChange={event => setEntered(event.target.checked)} />I have checked the actual return quantities (including zero if no packets were returned).</label>
  </section>;
}

export const quantityFields = [['Allocated', 'allocatedMl'], ['Undelivered', 'totalUndeliveredMl'], ['Extra sold', 'extraSalesMl'], ['Expected return', 'expectedReturnMl'], ['Actual return', 'actualReturnMl'], ['Difference', 'differenceMl']];
export function RoundTotals({ round }) {
  if (!round) return null;
  return <dl className="quantity-grid round-totals">{quantityFields.map(([label, field]) => <div key={field}><dt>{label}</dt><dd>{field === 'differenceMl' ? formatDifference(round[field]) : formatMl(round[field])}</dd></div>)}</dl>;
}
export function RoundSummary({ state }) {
  return <section className="surface stack"><div className="section-heading"><h2>Saved round</h2><span className={`status ${state.state}`}>{statusLabel(state.state)}</span></div>
    <RoundTotals round={state.round} />
    {state.round && <p>Reconciliation: <strong>{statusLabel(state.round.reconciliationStatus)}</strong></p>}
    {state.round && <p className="muted small">Assigned deliveryman: {state.round.linemanName || '—'}{state.round.submittedAt ? ` · Submitted by: ${state.round.submittedByOwner ? `${state.round.submittedByName || 'Owner'} (on behalf)` : (state.round.submittedByName || state.round.linemanName || 'Deliveryman')}` : ''}</p>}
    <details><summary>Recorded absences</summary><div className="stack">{state.customers.filter(customer => customer.entry).map(customer => <div key={customer.customerId} className="round-customer"><strong>{customer.name} · {customerReference(customer.customerId)} · {formatMl(customer.entry.undeliveredMl)}</strong><PacketSummary packets={customer.entry.packetItems} /></div>)}{!state.customers.some(customer => customer.entry) && <p>No recorded absences.</p>}</div></details>
    <details><summary>Extra sales and actual returns</summary><h3>Extra sold</h3><PacketSummary packets={state.extraSaleItems} /><p className="muted">{state.round?.extraSalesNote}</p><h3>Expected packet return</h3><PacketSummary packets={state.expectedPacketItems} /><h3>Returned</h3>{state.round?.returnEntered ? (state.returnItems.length ? <PacketSummary packets={state.returnItems} /> : <p>Explicit zero return</p>) : <p>Not entered</p>}</details>
    {state.issues.map(issue => <p className="notice" key={issue.code}>{issue.message}</p>)}
  </section>;
}
