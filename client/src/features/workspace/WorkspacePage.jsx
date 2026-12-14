import { useUnsavedWarning } from '../../lib/useUnsavedWarning.js';
import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useResource } from '../../lib/useResource.js';
import { useAuth } from '../auth/AuthContext.jsx';
import Modal from '../../components/ui/Modal.jsx';
import { ErrorNotice, Loading, LoadError } from '../../components/ui/States.jsx';
import { FocusedHeader } from '../../components/layout/AppHeader.jsx';

export function useBooths(revision = 0) { return useResource('/workspace/booths', revision); }
export function dashboardPath(id) { return `/owner/booths/${id}/dashboard`; }
export function OwnerHome() {
  const [revision, setRevision] = useState(0);
  const { data, loading, error } = useBooths(revision);
  if (loading) return <Loading label="Opening workspace…" />;
  if (error) return <LoadError error={error} retry={() => setRevision(value => value + 1)} />;
  const active = data.items.filter(booth => booth.active);
  return <Navigate replace to={active.length === 1 ? dashboardPath(active[0].id) : '/owner/workspace'} />;
}
function BoothForm({ booth, onClose, onSaved }) {
  const { handleApiError } = useAuth();
  const [name, setName] = useState(booth?.name || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const dirty = name !== (booth?.name || '');
  useUnsavedWarning(dirty, busy);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      await api(booth ? `/workspace/booths/${booth.id}` : '/workspace/booths', {
        method: booth ? 'PATCH' : 'POST', body: { name: name.trim() },
      });
      onSaved();
    } catch (error) { handleApiError(error); setError(error); }
    finally { setBusy(false); }
  }
  function requestClose() {
    if (busy) return;
    if (dirty && !window.confirm('Discard unsaved changes?')) return;
    onClose();
  }
  return <Modal title={booth ? 'Rename booth' : 'Add booth'} forced={busy} onClose={requestClose}>
    <form className="stack" onSubmit={submit}>
      <ErrorNotice error={error} />
      <label className="field">Booth name<input autoFocus required maxLength={60} value={name} disabled={busy}
        onChange={event => setName(event.target.value)} /></label>
      <div className="actions"><button type="button" disabled={busy} onClick={requestClose}>Cancel</button>
        <button type="submit" className="primary" disabled={busy || !name.trim()}>{busy ? 'Saving…' : 'Save booth'}</button></div>
    </form>
  </Modal>;
}
export default function WorkspacePage() {
  const { user } = useAuth();
  const [revision, setRevision] = useState(0);
  const [form, setForm] = useState(null);
  const { data, error, loading } = useBooths(revision);
  function saved() { setForm(null); setRevision(value => value + 1); }
  return <><FocusedHeader /><main className="page narrow stack">
    <div className="section-heading"><div><h1>{user.workspaceName}</h1><p className="muted">Select a booth to manage its delivery operations.</p></div>
      <button className="primary" disabled={loading || Boolean(error)} onClick={() => setForm({})}>Add booth</button></div>
    {loading && <Loading label="Loading booths…" />}{error && <LoadError error={error} retry={() => setRevision(value => value + 1)} />}
    {data && <section className="surface stack"><h2>Booths</h2>
      {!data.items.length && <div className="empty-state"><p>No booths yet. Create your first booth to get started.</p>
        <button className="primary" onClick={() => setForm({})}>Add first booth</button></div>}
      {data.items.map(booth => <div className="booth-row" key={booth.id}><div><strong>{booth.name}</strong><p className="muted">{booth.active ? 'Active' : 'Inactive · Historical records only'}</p></div>
        <div className="actions">{booth.active && <button onClick={() => setForm({ booth })}>Rename</button>}
          <Link className="button primary" to={dashboardPath(booth.id)}>Open</Link></div></div>)}
    </section>}
    {form && <BoothForm booth={form.booth} onClose={() => setForm(null)} onSaved={saved} />}
  </main></>;
}
