import { useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { api, boothApi } from '../../lib/api.js';
import { useResource } from '../../lib/useResource.js';
import { formatDate, formatMl, formatDifference } from '../../lib/format.js';
import { Loading, LoadError, ErrorNotice } from '../../components/ui/States.jsx';
import { Editor, Confirmation } from '../management/ManagementUI.jsx';
import { countsFromPackets, selections, absenceEntries, poolFromEntries, salesOptions, returnOptions, volumeOf } from './roundUtils.js';
import { AbsenceFields, PacketCounts, ReturnFields, RoundSummary } from './RoundFields.jsx';
import { useUnsavedWarning } from '../../lib/useUnsavedWarning.js';

function CorrectionEditor({ state, presets, path, onSaved }) {
  const legacy = state.round.quantityMode === 'legacy';
  const [tab, setTab] = useState(legacy ? 'return' : 'absences');
  const [absences, setAbsences] = useState(() => Object.fromEntries(state.customers.map(customer => [customer.customerId, countsFromPackets(customer.entry?.packetItems)])));
  const [sales, setSales] = useState(() => countsFromPackets(state.extraSaleItems));
  const [note, setNote] = useState(state.round.extraSalesNote || '');
  const [returns, setReturns] = useState(() => countsFromPackets(state.returnItems));
  const [entered, setEntered] = useState(state.round.returnEntered);
  const [dirty, setDirty] = useState(false);
  const [confirmBody, setConfirmBody] = useState(null);
  const [error, setError] = useState(null);
  useUnsavedWarning(dirty, false);
  const update = setter => value => { setter(value); setDirty(true); setError(null); };
  let entries = null;
  let pool = [];
  try { if (!legacy) { entries = absenceEntries(state.customers, absences); pool = poolFromEntries(state.customers, entries); } } catch { /* Show invalid selection at confirmation. */ }
  const salePackets = salesOptions(pool, state.extraSaleItems);
  const returnPackets = returnOptions(presets, state, true);
  let proposal = null;
  try {
    if (!legacy && entries === null) throw new Error('Correct the absence counts.');
    const extraSaleItems = legacy ? null : selections(sales, salePackets);
    const returnItems = selections(returns, returnPackets);
    const undelivered = legacy ? state.round.totalUndeliveredMl : volumeOf(pool, pool);
    const extra = legacy ? state.round.extraSalesMl : volumeOf(extraSaleItems, salePackets);
    const actual = entered ? volumeOf(returnItems, returnPackets) : null;
    proposal = { entries, extraSaleItems, returnItems, undelivered, extra, expected: undelivered - extra, actual };
  } catch { /* Invalid proposal stays visible. */ }
  function review() {
    if (!proposal || !entered) { setError(new Error('Correct packet counts and confirm actual returns before submitting.')); return; }
    const hadSavedNonzero = Boolean(state.round.returnEntered && (state.returnItems || []).length > 0);
    if (hadSavedNonzero && proposal.returnItems.length === 0 && !window.confirm('This will clear the previously saved returned packets and record an explicit zero return. Continue?')) return;
    const body = { rowVersion: state.round.rowVersion, confirm: true, extraSalesNote: note.trim() || null, returnItems: proposal.returnItems, returnEntered: true };
    if (!legacy) { body.entries = proposal.entries; body.extraSaleItems = proposal.extraSaleItems; }
    setConfirmBody(body);
  }
  return <><RoundSummary state={state} />
    {legacy && <p className="notice">Historical packet composition is unavailable. Absence and extra-sale quantities are read-only; actual returns and notes may be corrected.</p>}
    <section className="surface stack"><h2>Proposed correction</h2><div className="actions" role="group" aria-label="Correction sections">{(legacy ? ['return', 'note'] : ['absences', 'extra-sale', 'return', 'note']).map(item => <button key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>{({ absences: 'Absences', 'extra-sale': 'Extra sold', return: 'Return', note: 'Note' })[item]}</button>)}</div>
      {tab === 'absences' && <AbsenceFields customers={state.customers} counts={absences} onChange={value => { update(setAbsences)(value); setEntered(false); }} />}
      {tab === 'extra-sale' && <PacketCounts packets={salePackets} counts={sales} onChange={value => { update(setSales)(value); setEntered(false); }} />}
      {tab === 'return' && <ReturnFields options={returnPackets} counts={returns} onChange={update(setReturns)} entered={entered} setEntered={update(setEntered)} />}
      {tab === 'note' && <label className="field">Extra-sale note<textarea maxLength={200} value={note} onChange={event => update(setNote)(event.target.value)} /></label>}
      <table className="correction-comparison"><thead><tr><th>Quantity</th><th>Saved</th><th>Proposed</th></tr></thead><tbody>{[['Undelivered', 'totalUndeliveredMl', 'undelivered'], ['Extra sold', 'extraSalesMl', 'extra'], ['Expected', 'expectedReturnMl', 'expected'], ['Actual', 'actualReturnMl', 'actual']].map(([label, field, key]) => <tr key={field}><th>{label}</th><td>{formatMl(state.round[field])}</td><td>{formatMl(proposal?.[key])}</td></tr>)}<tr><th>Difference</th><td>{formatDifference(state.round.differenceMl)}</td><td>{formatDifference(proposal?.actual == null ? null : proposal.actual - proposal.expected)}</td></tr></tbody></table>
      {!proposal && <p className="notice">One or more packet selections exceed the available quantities.</p>}
      <ErrorNotice error={error} /><button className="primary" onClick={review}>Review and confirm correction</button>
    </section>
    {confirmBody && <Editor navigationGuarded title="Confirm corrected round" onClose={() => setConfirmBody(null)} onSaved={result => { setDirty(false); setConfirmBody(null); onSaved(result); }} label="Confirm and resubmit" submit={() => api(`${path}/owner-correction`, { method: 'POST', body: confirmBody })}><p>The corrected round will be submitted again and included in reports. The original deliveryman and submission metadata remain unchanged.</p></Editor>}
  </>;
}
export function CorrectionPage() {
  const { roundId } = useParams();
  const booth = useOutletContext();
  return <CorrectionLoader key={`${booth.id}:${roundId}`} booth={booth} roundId={roundId} />;
}
function CorrectionLoader({ booth, roundId }) {
  const [revision, setRevision] = useState(0);
  const [saved, setSaved] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const path = boothApi(booth.id, `daily-rounds/${roundId}`);
  const resource = useResource(path, revision);
  const catalogue = useResource('/workspace/return-presets', revision);
  const state = saved || resource.data;
  function reload() { setSaved(null); setRevision(value => value + 1); }
  return <main className="page narrow stack operations-page"><div className="section-heading"><div><h1>Owner round review</h1><p className="muted">{booth.name} · Round #{roundId} {state?.round && `· ${formatDate(state.round.deliveryDate)}`}</p></div><Link className="button" to={`/owner/booths/${booth.id}/reconciliation${state?.round ? `?date=${state.round.deliveryDate}` : ''}`}>Back to reconciliation</Link></div>
    {resource.error ? <LoadError error={resource.error} retry={reload} /> : !state ? <Loading /> : <>
      {state.permissions.canCorrect ? catalogue.error ? <LoadError error={catalogue.error} retry={reload} /> : !catalogue.data ? <Loading /> : <CorrectionEditor key={state.round.rowVersion} state={state} presets={catalogue.data.items} path={path} onSaved={setSaved} /> : <RoundSummary state={state} />}
      {state.permissions.canReopen && <button onClick={() => setConfirm(true)}>Reopen submitted round</button>}
      {state.state === 'reopened' && <p className="notice">Excluded from reports until confirmed again. Leaving this page does not undo reopening.</p>}
      {confirm && <Confirmation title="Reopen round?" message="This round will be excluded from reports until the owner confirms it again." method="POST" path={`${path}/reopen`} body={{ rowVersion: state.round.rowVersion, confirm: true }} onClose={() => setConfirm(false)} onSaved={result => { setConfirm(false); setSaved(result); }} label="Reopen" />}
      <button onClick={() => { if (window.confirm('Reload saved record and discard unsaved changes?')) reload(); }}>Reload saved record</button>
    </>}
  </main>;
}
