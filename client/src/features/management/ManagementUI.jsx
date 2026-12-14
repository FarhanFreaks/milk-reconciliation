import { useUnsavedWarning } from '../../lib/useUnsavedWarning.js';
import { useState, useRef } from 'react';
import { api } from '../../lib/api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import Modal from '../../components/ui/Modal.jsx';
import { ErrorNotice, Loading, LoadError, EmptyState } from '../../components/ui/States.jsx';
import { formatMl, formatDate } from '../../lib/format.js';
import { packetRequest } from './managementUtils.js';

export function useRevision() {
  const [revision, setRevision] = useState(0);
  return [revision, () => setRevision(value => value + 1)];
}

export function ResourceState({ resources, retry, children }) {
  const error = resources.find(resource => resource.error)?.error;
  if (error) return <LoadError error={error} retry={retry} />;
  if (resources.some(resource => resource.loading || !resource.data)) return <Loading />;
  return typeof children === 'function' ? children() : children;
}

// Keep errors in the editor and never silently repeat a failed mutation.
export function Editor({ navigationGuarded, ...props }) {
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const form = { ...props, busy, setBusy, dirty, setDirty };
  // React Router permits a single blocker. Correction already guards the whole page.
  return navigationGuarded ? <EditorForm {...form} /> : <GuardedEditor {...form} />;
}

function GuardedEditor(props) {
  const allowNavigation = useUnsavedWarning(props.dirty, props.busy);
  return <EditorForm {...props} onSaved={result => { allowNavigation(); props.onSaved(result); }} />;
}

function EditorForm({ busy, setBusy, dirty, setDirty, title, onClose, onSaved, submit, children, label = 'Save', disabled = false, onConflict }) {
  const { handleApiError } = useAuth();
  const [error, setError] = useState(null);
  const pending = useRef(false);
  async function save(event) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await submit(new FormData(event.currentTarget));
      setDirty(false);
      onSaved(result);
    } catch (failure) {
      handleApiError(failure);
      setError(failure);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  function requestClose() {
    if (busy) return;
    if (dirty && !window.confirm('Discard unsaved changes?')) return;
    onClose?.();
  }
  return <Modal title={title} onClose={requestClose} forced={busy} sheet>
    <form className="stack" onSubmit={save} onInput={() => setDirty(true)} onChange={() => setDirty(true)}>
      <ErrorNotice error={error} />
      {error?.code === 'VERSION_CONFLICT' && onConflict && <>
        {error.details?.customer && <p>Latest contact: {error.details.customer.name} · {error.details.customer.phone || 'No phone'}</p>}
        <button type="button" onClick={onConflict}>Reload latest record</button>
      </>}
      <fieldset className="bare-fieldset stack" disabled={busy}>{children}</fieldset>
      <div className="actions editor-actions">
        <button type="button" disabled={busy} onClick={requestClose}>Cancel</button>
        <button className="primary" disabled={busy || disabled}>{busy ? 'Saving…' : label}</button>
      </div>
    </form>
  </Modal>;
}

export function Confirmation({ navigationGuarded, title, message, path, body, method = 'PATCH', onClose, onSaved, label = 'Confirm' }) {
  return <Editor navigationGuarded={navigationGuarded} title={title} onClose={onClose} onSaved={onSaved} label={label}
    submit={() => api(path, { method, body })}><p>{message}</p></Editor>;
}

export function Field({ label, name, ...props }) {
  return <label className="field">{label}<input name={name} {...props} /></label>;
}

export function SelectField({ label, name, options, placeholder, ...props }) {
  return <label className="field">{label}<select name={name} {...props}>
    {placeholder && <option value="">{placeholder}</option>}
    {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select></label>;
}

export function ActiveBadge({ active, retired }) {
  return <span className={`management-status ${active ? 'is-active' : ''}`}>
    {retired ? 'Retired' : active ? 'Active' : 'Inactive'}
  </span>;
}

export function Directory({ columns, rows, empty = 'No records found' }) {
  if (!rows.length) return <EmptyState title={empty} />;
  return <div className="management-directory surface">
    <div className="management-row management-head" style={{ '--columns': columns.length }}>
      {columns.map(column => <span key={column}>{column}</span>)}
    </div>
    {rows.map(row => <div className="management-row" style={{ '--columns': columns.length }} key={row.id}>
      {row.cells.map((cell, index) => <div className="management-cell" key={columns[index]}>
        <span className="management-mobile-label">{columns[index]}</span>{cell}
      </div>)}
    </div>)}
  </div>;
}

export function PacketEditor({ presets, counts, setCounts }) {
  let total = null;
  try { total = packetRequest(counts, presets).totalMl; } catch { /* incomplete selection */ }
  return <section className="stack">
    <h3>Regular milk requirement</h3>
    <p className="muted small">Choose the number of packets of each product. The server calculates the exact milk volume.</p>
    {presets.filter(preset => preset.active && !preset.retiredAt).map(preset =>
      <label className="packet-choice" key={preset.id}>
        <span>{preset.productName}<small className="muted"> · {preset.packSizeMl} ml</small></span>
        <input type="number" min="0" max="1000" step="1" inputMode="numeric"
          aria-label={`${preset.productName} ${preset.packSizeMl} ml packet count`}
          value={counts[preset.id] ?? ''} placeholder="0"
          onChange={event => setCounts(previous => ({ ...previous, [preset.id]: event.target.value }))} />
      </label>)}
    {!presets.some(preset => preset.active && !preset.retiredAt) && <p>No active presets. Add products in Settings first.</p>}
    <div className="section-heading"><strong>Total regular quantity</strong><strong>{formatMl(total)}</strong></div>
  </section>;
}

export function PacketSummary({ packets }) {
  if (packets == null) return <span className="muted">Packet composition unavailable</span>;
  return <div className="packet-summary">{packets.map(packet => <span key={packet.presetId}>
    {packet.productName} · {packet.unitVolumeMl} ml × {packet.quantityCount}
  </span>)}</div>;
}

export function DateRange({ from, to }) {
  return <span>{formatDate(from)} – {to ? formatDate(to) : 'Open'}</span>;
}
