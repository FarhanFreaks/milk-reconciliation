import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useOutletContext } from 'react-router-dom';
import { api, boothApi, withQuery } from '../../lib/api.js';
import { useUnsavedWarning } from '../../lib/useUnsavedWarning.js';
import { useResource } from '../../lib/useResource.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { Loading, LoadError, ErrorNotice, EmptyState } from '../../components/ui/States.jsx';
import { useDraftSave } from './useDraftSave.js';
import { customerReference } from '../management/managementUtils.js';
import { Confirmation, PacketSummary } from '../management/ManagementUI.jsx';
import { formatDate, formatMl, formatDifference } from '../../lib/format.js';
import { steps, countsFromPackets, selections, absenceEntries, poolFromEntries, salesOptions, returnOptions, sameSelections, volumeOf } from './roundUtils.js';
import { AbsenceFields, PacketCounts, ReturnFields, RoundSummary } from './RoundFields.jsx';

// A write remains in the original scope. Never retry an ambiguous network failure automatically.
export function useRoundWrite(onSaved) {
  const { handleApiError } = useAuth();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function write(action) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try { onSaved(await action()); }
    catch (failure) { handleApiError(failure); setError(failure); }
    finally { pending.current = false; setBusy(false); }
  }
  return { busy, error, write };
}

function Preview({ state, path, territoryId, date, onSaved }) {
  const { write, busy, error } = useRoundWrite(onSaved);
  useUnsavedWarning(false, busy);
  return <section className="surface stack"><h2>Daily allocation preview</h2>
    <p>{state.customers.length} eligible customers</p>
    {state.customers.map(customer => <div className="section-heading" key={customer.customerId}><span>{customer.name} · {customerReference(customer.customerId)}</span><strong>{formatMl(customer.regularQuantityMl)}</strong></div>)}
    {state.issues.map(issue => <p key={issue.code} className="notice">{issue.message}</p>)}
    <ErrorNotice error={error} />
    {state.permissions.canEdit && <button className="primary" disabled={busy} onClick={() => write(() => api(path, { method: 'POST', body: { territoryId: Number(territoryId), date } }))}>{busy ? 'Starting…' : 'Start daily round'}</button>}
    {!state.permissions.canEdit && <p className="muted">This preview cannot be edited.</p>}
  </section>;
}

function StepEditor({ state, step, path, base, presets, onSaved, reload }) {
  const navigate = useNavigate();
  const returnRecheck = Boolean(state.round.returnRecheckRequired);
  const [absences, setAbsences] = useState(() => Object.fromEntries(state.customers.map(customer => [customer.customerId, countsFromPackets(customer.entry?.packetItems)])));
  const [sales, setSales] = useState(() => countsFromPackets(state.extraSaleItems));
  const [note, setNote] = useState(state.round.extraSalesNote || '');
  const [returns, setReturns] = useState(() => countsFromPackets(state.returnItems));
  const [entered, setEntered] = useState(Boolean(state.round.returnEntered) && !returnRecheck);
  const [confirm, setConfirm] = useState(false);
  const [validation, setValidation] = useState(null);
  const next = steps[steps.indexOf(step) + 1];
  const previous = steps[steps.indexOf(step) - 1];
  const { busy, dirty, error, markEdited, saveSection } = useDraftSave(path, state.round, onSaved, goTo);
  const allowNextNavigation = useUnsavedWarning(dirty, busy);
  function goTo(destination) {
    if (destination === `${base}/${step}`) return;
    allowNextNavigation();
    navigate(destination);
  }
  const change = setter => value => { setter(value); markEdited(); setValidation(null); };
  const savedEntries = state.customers.filter(customer => customer.entry).map(customer => ({ customerId: customer.customerId, packetItems: customer.entry.packetItems }));
  const pool = poolFromEntries(state.customers, savedEntries);
  const salePackets = salesOptions(pool, state.extraSaleItems);
  const returnPackets = returnOptions(presets, state, false);
  // Saved inactive return lines remain visible; the backend decides whether a changed selection is legal.
  for (const item of state.returnItems || []) if (!returnPackets.some(packet => packet.presetId === item.presetId)) returnPackets.push({ ...item, quantityCount: 1000 });
  let soldMl = null;
  try { soldMl = volumeOf(selections(sales, salePackets), salePackets); } catch { /* Invalid counts remain editable. */ }
  function save(destination = null) {
    if (!dirty && (step !== 'return' || entered)) {
      if (destination) goTo(destination);
      return;
    }
    try {
      const body = {};
      if (step === 'absences') body.entries = absenceEntries(state.customers, absences);
      if (step === 'extra-sale') { body.extraSaleItems = selections(sales, salePackets); body.extraSalesNote = note.trim() || null; }
      if (step === 'return') {
        if (!entered) throw new Error('Confirm actual returned packets, including an explicit zero.');
        const nextReturnItems = selections(returns, returnPackets);
        const hadSavedNonzero = Boolean(state.round.returnEntered && (state.returnItems || []).length > 0);
        if (hadSavedNonzero && nextReturnItems.length === 0 && !window.confirm('This will clear the previously saved returned packets and record an explicit zero return. Continue?')) return;
        body.returnItems = nextReturnItems; body.returnEntered = true;
        // Omit unchanged lines so retired historical return snapshots remain valid.
        if (sameSelections(body.returnItems, state.returnItems)) delete body.returnItems;
      }
      setValidation(null);
      saveSection(body, destination);
    } catch (failure) { setValidation(failure); }
  }

  function changeStep(event) {
    if (!dirty || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    save(event.currentTarget.pathname);
  }

  // Read the latest render even when input and blur occur in one event loop turn.
  const autosave = useRef(null);
  useEffect(() => {
    autosave.current = () => {
      if (dirty && !error && (step !== 'return' || entered)) save();
    };
  });
  // Full, Clear and No extra sale have no numeric field to blur.
  useEffect(() => {
    if (!dirty || error || step === 'return') return;
    const timer = setTimeout(() => autosave.current(), 500);
    return () => clearTimeout(timer);
  }, [absences, sales, note, dirty, error, step]);
  useEffect(() => {
    function onHidden() {
      if (document.hidden) autosave.current();
    }
    document.addEventListener('visibilitychange', onHidden);
    return () => document.removeEventListener('visibilitychange', onHidden);
  }, []);
  function handleFieldBlur(event) {
    if (['INPUT', 'TEXTAREA'].includes(event.target.tagName)) {
      // Let clicks on Save, Back and step links carry their destination.
      if (event.relatedTarget?.closest('button, a')) return;
      autosave.current();
    }
  }
  return <><nav className="round-stepper" aria-label="Round steps">{steps.map((item, index) => <Link onClick={changeStep} key={item} className={step === item ? 'selected' : ''} aria-current={step === item ? 'step' : undefined} to={`${base}/${item}`}>{index + 1}. {['Absences', 'Extra sold', 'Return', 'Review'][index]}</Link>)}</nav>
    {step === 'review' ? <><RoundSummary state={state} />
      <p className="muted">Check all saved quantities. A nonzero return difference does not prevent submission.</p>
      {!state.round.returnEntered && <Link to={`${base}/return`}>Enter returned milk or choose No milk returned</Link>}
      {returnRecheck && <Link to={`${base}/return`}>Expected return changed. Recheck actual returned packets in the Return step.</Link>}
      {state.round.expectedReturnMl === null && <Link to={`${base}/extra-sale`}>Correct extra sales</Link>}
      <button onClick={reload}>Reload saved round</button>
      <button className="primary" disabled={!state.permissions.canSubmit || returnRecheck} onClick={() => setConfirm(true)}>Submit round</button>
      {confirm && <Confirmation navigationGuarded title="Submit daily round?" message={`Expected ${formatMl(state.round.expectedReturnMl)} · Actual ${formatMl(state.round.actualReturnMl)} · Difference ${formatDifference(state.round.differenceMl)}. Submission locks the round. Only the owner can reopen it.`} method="POST" path={`${path}/${state.round.id}/submit`} body={{ rowVersion: state.round.rowVersion, confirm: true }} onClose={() => setConfirm(false)} onSaved={result => { setConfirm(false); onSaved(result); }} label="Confirm submission" />}</> :
      <section className="surface stack" onBlur={handleFieldBlur}><fieldset disabled={busy && step === 'return'} className="bare-fieldset stack">
        {step === 'absences' && <AbsenceFields customers={state.customers} counts={absences} onChange={change(setAbsences)} />}
        {step === 'extra-sale' && <><h2>Extra milk sold</h2><p className="muted">Aggregate sales for this territory and date. Only undelivered packets can be sold.</p>
          {state.issues.filter(issue => issue.code === 'EXTRA_SALE_EXCEEDS_UNDELIVERED').map(issue => <p className="notice" key={issue.code}>{issue.message}</p>)}
          <div className="actions"><button type="button" onClick={() => { change(setSales)({}); }}>No extra sale</button></div>
          <PacketCounts packets={salePackets} counts={sales} onChange={change(setSales)} />{!salePackets.length && <p>No undelivered packets available.</p>}
          <p aria-live="polite">Undelivered: {formatMl(state.round.totalUndeliveredMl)} · Extra sold: {formatMl(soldMl)} · Expected return: {formatMl(soldMl === null ? null : state.round.totalUndeliveredMl - soldMl)}</p>
          <label className="field">Note (optional)<textarea maxLength={200} value={note} onChange={event => change(setNote)(event.target.value)} /></label></>}
        {step === 'return' && <><p>Expected return: <strong>{formatMl(state.round.expectedReturnMl)}</strong></p><PacketSummary packets={state.expectedPacketItems} /><ReturnFields expectedMl={state.round.expectedReturnMl} options={returnPackets} counts={returns} onChange={change(setReturns)} entered={entered} setEntered={change(setEntered)} /></>}
        </fieldset>
        <ErrorNotice error={validation || error} />
        {error && error.status !== 409 && <button disabled={busy} onClick={() => save()}>Retry save</button>}
        {error && <button disabled={busy} onClick={() => { if (window.confirm('Reload saved round and discard local edits?')) reload(); }}>Reload saved round</button>}
        <div className="round-footer actions"><span role="status" className="muted small">{busy ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved server state'}</span>{previous && <Link onClick={changeStep} className="button" to={`${base}/${previous}`}>Back</Link>}
          <button className="primary" onClick={() => save(`${base}/${next}`)}>Save and continue</button></div>
      </section>}
  </>;
}

export function RoundPage({ owner = false }) {
  const { territoryId, date, step } = useParams();
  const booth = useOutletContext();
  const { user } = useAuth();
  const path = owner ? boothApi(booth.id, 'daily-rounds') : '/daily-rounds';
  const base = `${owner ? `/owner/booths/${booth.id}` : '/lineman'}/round/${territoryId}/${date}`;
  const back = owner ? `/owner/booths/${booth.id}/reconciliation?date=${date}` : '/lineman';
  const boothName = owner ? booth?.name : user?.boothName;
  return <RoundLoader key={`${path}:${territoryId}:${date}`} {...{ path, base, back, boothName, territoryId, date, step, owner }} />;
}
function RoundLoader({ path, base, back, boothName, territoryId, date, step, owner }) {
  const [revision, setRevision] = useState(0);
  const [saved, setSaved] = useState(null);
  const resource = useResource(withQuery(path, { territoryId, date }), revision);
  const catalogue = useResource(owner ? '/workspace/return-presets' : '/return-presets', revision);
  const state = saved || resource.data;
  const reload = () => { setSaved(null); setRevision(value => value + 1); };
  return <main className="page narrow stack operations-page"><div className="section-heading"><div><h1>Daily round</h1><p className="muted">{boothName ? `${boothName} · ` : ''}{formatDate(date)} · Territory #{territoryId}</p></div><Link className="button" to={back}>Back to {owner ? 'reconciliation' : 'home'}</Link></div>
    {!steps.includes(step) ? <EmptyState title="Invalid round step"><Link to={`${base}/absences`}>Open absences</Link></EmptyState> : resource.error ? <LoadError error={resource.error} retry={reload} /> : !state ? <Loading /> : !state.round ? <Preview state={state} path={path} territoryId={territoryId} date={date} onSaved={setSaved} /> :
      !state.permissions.canEdit ? <RoundSummary state={state} /> : catalogue.error ? <LoadError error={catalogue.error} retry={reload} /> : !catalogue.data ? <Loading /> : <StepEditor key={`${step}:${revision}`} state={state} step={step} path={path} base={base} presets={catalogue.data.items} onSaved={setSaved} reload={reload} />}
  </main>;
}
