import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { actorHeaders, api, boothApi, withQuery } from '../../lib/api.js';
import { useResource } from '../../lib/useResource.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { formatMl, formatDate } from '../../lib/format.js';
import { EmptyState, ErrorNotice } from '../../components/ui/States.jsx';
import Modal from '../../components/ui/Modal.jsx';
import { ActiveBadge, DateRange, Directory, Editor, Field, PacketEditor, PacketSummary, ResourceState, SelectField, useRevision } from './ManagementUI.jsx';
import { customerReference, findDuplicateCandidates, initialCounts, packetRequest } from './managementUtils.js';
import { statusOptions } from './PeoplePages.jsx';

const territoryOptions = territories => territories.map(item => ({ value: item.id, label: item.name }));
const customerPath = (boothId, id) => `/owner/booths/${boothId}/customers/${id}/quantity`;

function Registration({ booth, territories, presets, onClose, onSaved }) {
  const { businessDate } = useAuth();
  const [counts, setCounts] = useState({});
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [date, setDate] = useState(businessDate);
  const [candidates, setCandidates] = useState(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const location = useLocation();
  const [retry, setRetry] = useState('');
  const idempotencyKeyRef = useRef(null);
  function clearReview() {
    setCandidates(null);
    setAcknowledged(false);
    setRetry('');
    idempotencyKeyRef.current = null;
  }
  function updateCounts(next) { setCounts(next); clearReview(); }

  async function reviewDuplicates(path) {
    // Include today's customers even when registration is future-dated.
    const dates = [...new Set([businessDate, date])];
    let lists;
    try {
      lists = await Promise.all(dates.map(day => api(
        withQuery(path, { status: 'all', date: day }), { headers: actorHeaders() },
      )));
    } catch (error) {
      clearReview();
      setRetry('Retry duplicate check');
      throw error;
    }
    const currentIds = new Set(lists[0].items.map(item => item.id));
    const records = new Map(lists.flatMap(list => list.items).map(item => [item.id, item]));
    const matches = findDuplicateCandidates([...records.values()], name, phone)
      .map(item => ({ ...item, manageable: currentIds.has(item.id) }));
    if (matches.length && (!acknowledged || JSON.stringify(candidates) !== JSON.stringify(matches))) {
      setCandidates(matches);
      setAcknowledged(false);
      setRetry('');
      throw new Error('Review the possible duplicate customers before continuing.');
    }
  }

  async function register(form) {
    const body = { name: name.trim(), phone: phone.trim() || null, territoryId: Number(form.get('territoryId')),
      activeFrom: date, packetItems: packetRequest(counts, presets).items };
    const path = boothApi(booth.id, 'customers');
    // An explicit retry of an unchanged, uncertain write uses the original key.
    if (!idempotencyKeyRef.current) await reviewDuplicates(path);
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
    try {
      return await api(path, { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKeyRef.current } });
    } catch (error) {
      if (!error.status || error.status >= 500) {
        setRetry('Retry same registration');
        throw new Error('Registration may have been saved. Retry unchanged to recover the result, or check the directory before editing.');
      }
      if (error.status !== 401 && error.code !== 'SESSION_ACTOR_MISMATCH') clearReview();
      throw error;
    }
  }
  return <Editor title="Add customer" onClose={onClose} onSaved={onSaved} submit={register} label={retry || 'Add customer'}>
    <h3>Customer information</h3>
    <Field label="Customer name" name="name" required maxLength={80} value={name} onChange={event => { setName(event.target.value); clearReview(); }} />
    <Field label="Phone (optional)" name="phone" type="tel" maxLength={20} value={phone} onChange={event => { setPhone(event.target.value); clearReview(); }} />
    <SelectField label="Territory" name="territoryId" required defaultValue="" placeholder="Select territory" options={territoryOptions(territories.filter(item => item.active))} onChange={clearReview} />
    <Field label="First delivery date" name="activeFrom" type="date" required value={date} onChange={event => { setDate(event.target.value); clearReview(); }} />
    <PacketEditor presets={presets} counts={counts} setCounts={updateCounts} />
    {candidates?.length > 0 && <div className="notice duplicate-review"><div className="stack">
      <strong>Possible duplicate customers</strong><p>Similar records already exist. Review their references before adding a distinct customer.</p>
      {candidates.map(item => <div className="section-heading" key={item.id}>
        <span>{customerReference(item.id)} · {item.name} · {item.phone || 'No phone'} · {item.territoryName} · {item.active ? 'Active' : 'Inactive'} · {item.currentQuantityMl == null ? 'Quantity unavailable' : formatMl(item.currentQuantityMl)}</span>
        {item.manageable ? <Link className="text-link" to={customerPath(booth.id, item.id)} state={{ backSearch: location.search }}>
          {item.active ? 'View / manage' : 'Review for reactivation'}
        </Link> : <span>Outside today's directory</span>}
      </div>)}
      <label className="check-field"><input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} /> This is a different customer.</label>
    </div></div>}
  </Editor>;
}

const defaultFilters = today => ({ search: '', territoryId: '', status: 'active', date: today });
function normalizeDate(value, fallback) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value : fallback;
}
function FilterFields({ filters, setFilters, territories }) {
  const update = (name, value) => setFilters(previous => ({ ...previous, [name]: value }));
  return <>
    <Field label="Search name, phone or reference" value={filters.search} onChange={event => update('search', event.target.value)} maxLength={100} />
    <SelectField label="Territory" options={territoryOptions(territories)} placeholder="All territories" value={filters.territoryId} onChange={event => update('territoryId', event.target.value)} />
    <SelectField label="Status" options={statusOptions} value={filters.status} onChange={event => update('status', event.target.value)} />
    <Field label="Eligibility date" type="date" value={filters.date} onChange={event => update('date', event.target.value)} />
  </>;
}

export function CustomersPage() {
  const booth = useOutletContext();
  const { businessDate } = useAuth();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [revision, reload] = useRevision();
  const filters = {
    search: searchParams.get('search') || '',
    territoryId: searchParams.get('territoryId') || '',
    status: searchParams.get('status') || 'active',
    date: searchParams.has('date') ? searchParams.get('date') : businessDate,
  };
  function setFilters(nextOrUpdater) {
    const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(filters) : nextOrUpdater;
    const params = new URLSearchParams();
    if (next.search) params.set('search', next.search);
    if (next.territoryId) params.set('territoryId', next.territoryId);
    if (next.status && next.status !== 'active') params.set('status', next.status);
    if (next.date !== businessDate) params.set('date', next.date);
    setSearchParams(params, { replace: true });
  }
  const effectiveDate = normalizeDate(filters.date, businessDate);
  const [draftFilters, setDraftFilters] = useState(null);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState('');
  const territories = useResource(boothApi(booth.id, 'territories?includeInactive=true'), revision);
  const presets = useResource('/workspace/return-presets', revision);
  const directory = useResource(withQuery(boothApi(booth.id, 'customers'), { ...filters, date: effectiveDate, search: filters.search.trim() }), revision);
  const items = directory.data?.items || [];
  const canAdd = booth.active && territories.data?.items.some(item => item.active) && presets.data?.items.length > 0;
  function saved(customer) {
    setAdding(false);
    setNotice(`${customerReference(customer.id)} added. ${customer.territoryId === null ? 'Registration becomes visible on its first delivery date.' : 'Customer saved successfully.'}`);
    reload();
  }
  return <main className="page stack management-page">
    <div className="section-heading"><div><h1>Customers</h1><p className="muted">{booth.name} · Customer directory</p></div><button className="primary" disabled={!canAdd} onClick={() => { setNotice(''); setAdding(true); }}>Add customer</button></div>
    {!booth.active && <p className="notice">Inactive booth. Current master-data operations are unavailable; use historical reports.</p>}
    {notice && <p className="notice success" role="status">{notice}</p>}
    <ResourceState resources={[territories, presets]} retry={reload}>
      {booth.active && !canAdd && <p className="notice">An active territory and packet preset are required before registering customers.</p>}
      <div className="management-filters customer-desktop-filters"><FilterFields filters={filters} setFilters={setFilters} territories={territories.data?.items || []} /><button onClick={() => setFilters(defaultFilters(businessDate))}>Reset filters</button></div>
      <div className="customer-mobile-filters actions"><button onClick={() => setDraftFilters({ ...filters })}>Filter customers</button><button onClick={() => setFilters(defaultFilters(businessDate))}>Reset</button></div>
      <p className="muted small">{formatDate(effectiveDate)} · {filters.status === 'all' ? 'All statuses' : filters.status === 'active' ? 'Active' : 'Inactive'} · {filters.territoryId ? territories.data?.items.find(item => String(item.id) === filters.territoryId)?.name : 'All territories'}{filters.search && ` · Search: ${filters.search}`}</p>
      <ResourceState resources={[directory]} retry={reload}>
        <p className="muted small">{items.length} customers shown</p>
        <Directory columns={['Customer', 'Territory', 'Daily requirement', 'Status', 'Actions']} rows={items.map(customer => ({ id: customer.id, cells: [
          <div><strong>{customer.name}</strong><p className="muted small">{customerReference(customer.id)} · {customer.phone || 'No phone'} · First delivery {formatDate(customer.activeFrom)}</p></div>, customer.territoryName || '—',
          <div><strong>{formatMl(customer.currentQuantityMl)}</strong><PacketSummary packets={customer.currentPacketItems} /></div>, <ActiveBadge active={customer.active} />,
          effectiveDate === businessDate ? <Link className="button" to={customerPath(booth.id, customer.id)} state={{ backSearch: location.search }}>View / manage</Link> : <span className="muted small">Dated view · reset date to manage</span>,
        ] }))} empty="No matching customers" />
      </ResourceState>
    </ResourceState>
    {adding && <Registration booth={booth} territories={territories.data.items} presets={presets.data.items} onClose={() => setAdding(false)} onSaved={saved} />}
    {draftFilters && <Modal title="Filter customers" sheet onClose={() => setDraftFilters(null)}><form className="stack" onSubmit={event => { event.preventDefault(); setFilters(draftFilters); setDraftFilters(null); }}>
      <FilterFields filters={draftFilters} setFilters={setDraftFilters} territories={territories.data?.items || []} />
      <div className="actions"><button type="button" onClick={() => setDraftFilters(defaultFilters(businessDate))}>Reset</button><button className="primary">Apply filters</button></div>
    </form></Modal>}
  </main>;
}

function QuantityEditor({ customer, presets, latest, path, today, onClose, onSaved, onConflict }) {
  const [counts, setCounts] = useState(() => initialCounts(latest?.packetItems?.filter(packet => presets.some(preset => preset.id === packet.presetId && preset.active && !preset.retiredAt))));
  return <Editor title="Change daily requirement" onClose={onClose} onSaved={onSaved} onConflict={onConflict} submit={form => api(`${path}/quantity-history`, {
    method: 'POST', body: { rowVersion: customer.rowVersion, effectiveFrom: form.get('effectiveFrom'), packetItems: packetRequest(counts, presets).items },
  })}>
    <p>{customer.name} · {customerReference(customer.id)}</p>
    <p className="muted small">Latest requirement: {formatMl(latest?.quantityMl)} from {formatDate(latest?.effectiveFrom)}. Choose a later effective date; submitted records cannot be rewritten.</p>
    {latest?.packetItems == null && <p className="notice">Historical packet composition is unavailable. Select the new requirement explicitly.</p>}
    {latest?.packetItems?.some(packet => !presets.some(preset => preset.id === packet.presetId && preset.active && !preset.retiredAt)) && <p className="notice">Some previous presets are unavailable. Choose a replacement before saving.</p>}
    <Field label="Effective from" name="effectiveFrom" type="date" required defaultValue={today > (latest?.effectiveFrom || '') ? today : ''} />
    <PacketEditor presets={presets} counts={counts} setCounts={setCounts} />
  </Editor>;
}

function TransferEditor({ customer, booth, path, today, onClose, onSaved, onConflict }) {
  const [destinationBooth, setDestinationBooth] = useState(String(booth.id));
  const [territoryId, setTerritoryId] = useState('');
  const [revision, reload] = useRevision();
  const booths = useResource('/workspace/booths', revision);
  const territories = useResource(boothApi(destinationBooth, 'territories'), revision);
  const choices = (territories.data?.items || []).filter(item => item.active && item.id !== customer.territoryId);
  return <Editor title="Transfer territory" onClose={onClose} onSaved={onSaved} onConflict={onConflict} disabled={!booths.data || !territories.data || !territoryId}
    submit={form => api(`${path}/transfer`, { method: 'POST', body: { rowVersion: customer.rowVersion, toTerritoryId: Number(territoryId), effectiveFrom: form.get('effectiveFrom'), confirm: true } })} label="Confirm transfer">
    <p>{customer.name} currently belongs to {booth.name} · {customer.territoryName}.</p>
    {(booths.error || territories.error) ? <div className="stack"><ErrorNotice error={booths.error || territories.error} /><button type="button" onClick={reload}>Retry</button></div> : (booths.loading || territories.loading) ? <p role="status">Loading destinations…</p> : <>
      <SelectField label="Destination booth" value={destinationBooth} options={(booths.data?.items || []).filter(item => item.active).map(item => ({ value: item.id, label: item.name }))} onChange={event => { setDestinationBooth(event.target.value); setTerritoryId(''); }} />
      <SelectField label="Destination territory" required placeholder="Select territory" options={territoryOptions(choices)} value={territoryId} onChange={event => setTerritoryId(event.target.value)} />
      {!choices.length && <p className="muted">No other active territories in this booth.</p>}
    </>}
    <Field label="Effective from" name="effectiveFrom" type="date" required min={today} defaultValue={today} />
    <p className="notice">The customer's reference remains unchanged. Historical rounds stay in the original booth. Read each booth's reports separately.</p>
    <label className="check-field"><input type="checkbox" required /> I confirm this territory transfer.</label>
  </Editor>;
}

function ServiceEditor({ customer, action, path, today, onClose, onSaved, onConflict }) {
  const deactivate = action === 'deactivate';
  const fieldName = deactivate ? 'lastDeliveryDate' : 'reactivationDate';
  return <Editor title={deactivate ? 'Deactivate customer' : 'Reactivate customer'} onClose={onClose} onSaved={onSaved} onConflict={onConflict} label="Confirm"
    submit={form => api(`${path}/${action}`, { method: 'POST', body: { rowVersion: customer.rowVersion, [fieldName]: form.get(fieldName), confirm: true } })}>
    <p>{customerReference(customer.id)} · {customer.name}</p>
    <Field label={deactivate ? 'Last delivery date (inclusive)' : 'First delivery date after reactivation'} name={fieldName} type="date" required defaultValue={today} min={deactivate ? undefined : today} />
    <p className="muted">{deactivate ? 'Milk delivery continues through the last delivery date. Historical absences remain unchanged.' : 'A new service period will be opened without changing prior history.'}</p>
    <label className="check-field"><input type="checkbox" required /> Confirm this service change.</label>
  </Editor>;
}

export function CustomerDetailPage() {
  const booth = useOutletContext();
  const { id } = useParams();
  const { businessDate } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [revision, reload] = useRevision();
  const [editor, setEditor] = useState(null);
  const [notice, setNotice] = useState('');
  const root = boothApi(booth.id, 'customers');
  const path = `${root}/${encodeURIComponent(id)}`;
  const directory = useResource(withQuery(root, { status: 'all', search: `CUS-${id}` }), revision);
  const customer = directory.data?.items.find(item => String(item.id) === id);
  const history = useResource(customer ? `${path}/history` : null, revision);
  const quantities = useResource(customer ? `${path}/quantity-history` : null, revision);
  const presets = useResource('/workspace/return-presets?includeInactive=true', revision);
  const latest = quantities.data?.items.at(-1);
  const periods = history.data?.servicePeriods || [];
  const openService = periods.some(item => item.activeFrom <= businessDate && item.activeUntil === null);
  const scheduledReactivation = periods.find(item => item.activeFrom > businessDate && item.activeUntil === null);
  const canReactivate = !openService && !scheduledReactivation && Boolean(periods.at(-1)?.activeUntil) && periods.at(-1).activeUntil < businessDate;
  const membership = history.data?.currentMembership;
  const scheduled = history.data?.scheduledMembership;
  const close = () => setEditor(null);
  function reloadRecord() {
    close();
    setNotice('');
    reload();
  }
  function editContact(form) {
    const name = form.get('name').trim();
    const phone = form.get('phone').trim() || null;
    if (name === customer.name && phone === customer.phone) throw new Error('No changes to save.');
    const body = { rowVersion: customer.rowVersion };
    if (name !== customer.name) body.name = name;
    if (phone !== customer.phone) body.phone = phone;
    return api(path, { method: 'PATCH', body });
  }
  function saved(result) {
    close();
    if (result?.destinationBoothId && result.effectiveFrom <= businessDate && result.destinationBoothId !== booth.id) {
      navigate(customerPath(result.destinationBoothId, customer.id));
      return;
    }
    setNotice('Changes saved successfully.'); reload();
  }
  return <main className="page stack management-page">
    <Link className="text-link" to={`/owner/booths/${booth.id}/customers${location.state?.backSearch || ''}`}>← Customer directory</Link>
    <ResourceState resources={[directory]} retry={reload}>{() =>
      !customer ? <EmptyState title="Customer record unavailable"><p>The customer may now belong to another booth, or is not yet effective.</p></EmptyState> : <>
        <div className="section-heading"><div><h1>{customer.name}</h1><p className="muted">{customerReference(customer.id)} · {customer.phone || 'No phone'} · First delivery {formatDate(customer.activeFrom)}</p></div><ActiveBadge active={customer.active} /></div>
        {notice && <p role="status" className="notice success">{notice}</p>}
        <ResourceState resources={[history, quantities, presets]} retry={reload}>{() => <>
          <section className="surface stack"><h2>Current requirement</h2><strong className="management-quantity">{formatMl(customer.currentQuantityMl)}</strong><PacketSummary packets={customer.currentPacketItems} />
            <p className="muted">{booth.name} · {membership?.territoryName || 'No current territory'}</p>
            {scheduled && <p className="notice">Scheduled transfer: {scheduled.territoryName} · Booth {scheduled.boothId} · {formatDate(scheduled.effectiveFrom)}</p>}
            {scheduledReactivation && <p className="notice">Reactivation scheduled for {formatDate(scheduledReactivation.activeFrom)}.</p>}
            <div className="actions"><button disabled={!booth.active} onClick={() => setEditor('edit')}>Edit customer details</button>
              <button disabled={!booth.active || Boolean(scheduled)} onClick={() => setEditor('transfer')}>Transfer territory</button>
              <button disabled={!booth.active || (!openService && !canReactivate)} onClick={() => setEditor(openService ? 'deactivate' : 'reactivate')}>{openService ? 'Deactivate service' : 'Reactivate service'}</button></div>
            {!openService && !canReactivate && !scheduledReactivation && <p className="muted small">The current service period has a scheduled end. Reactivation is available after the end date.</p>}
          </section>
          <div className="section-heading"><h2>Quantity history</h2><button className="primary" disabled={!booth.active} onClick={() => setEditor('quantity')}>Change daily requirement</button></div>
          <Directory columns={['Effective period', 'Quantity', 'Packet composition', 'State']} rows={quantities.data.items.map(item => ({ id: item.id, cells: [
            <DateRange from={item.effectiveFrom} to={item.effectiveTo} />, formatMl(item.quantityMl), <PacketSummary packets={item.packetItems} />,
            item.effectiveFrom > businessDate ? 'Scheduled' : item.effectiveTo && item.effectiveTo < businessDate ? 'Historical' : 'Current',
          ] }))} empty="No quantity history" />
          <h2>Service periods</h2><Directory columns={['Service period', 'State']} rows={periods.map(item => ({ id: item.id, cells: [<DateRange from={item.activeFrom} to={item.activeUntil} />, item.activeFrom > businessDate ? 'Scheduled' : item.activeUntil && item.activeUntil < businessDate ? 'Ended' : 'Current'] }))} empty="No service periods" />
        </>}</ResourceState>
        {editor === 'edit' && <Editor title="Edit customer details" onClose={close} onSaved={saved} onConflict={reloadRecord} submit={editContact}>
          <Field label="Name" name="name" required maxLength={80} defaultValue={customer.name} /><Field label="Phone (optional)" name="phone" type="tel" maxLength={20} defaultValue={customer.phone || ''} />
        </Editor>}
        {editor === 'quantity' && presets.data && <QuantityEditor customer={customer} presets={presets.data.items} latest={latest} path={path} today={businessDate} onClose={close} onSaved={saved} onConflict={reloadRecord} />}
        {editor === 'transfer' && <TransferEditor customer={customer} booth={booth} path={path} today={businessDate} onClose={close} onSaved={saved} onConflict={reloadRecord} />}
        {['deactivate', 'reactivate'].includes(editor) && <ServiceEditor customer={customer} action={editor} path={path} today={businessDate} onClose={close} onSaved={saved} onConflict={reloadRecord} />}
      </>
    }</ResourceState>
  </main>;
}
