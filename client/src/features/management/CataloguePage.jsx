import { useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { api, boothApi } from '../../lib/api.js';
import { useResource } from '../../lib/useResource.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { ActiveBadge, Confirmation, Directory, Editor, Field, ResourceState, useRevision } from './ManagementUI.jsx';

const path = '/workspace/return-presets';
function PresetEditor({ preset, onClose, onSaved }) {
  return <Editor title={preset ? 'Edit packet preset' : 'Add packet preset'} onClose={onClose} onSaved={onSaved}
    submit={form => api(preset ? `${path}/${preset.id}` : path, { method: preset ? 'PATCH' : 'POST', body: {
      productName: form.get('productName').trim(), packSizeMl: Number(form.get('packSizeMl')), sortOrder: Number(form.get('sortOrder')),
    } })}>
    <Field label="Product name" name="productName" required maxLength={60} defaultValue={preset?.productName || ''} />
    <Field label="Packet size (ml)" name="packSizeMl" type="number" min="1" max="20000" step="1" required defaultValue={preset?.packSizeMl || ''} />
    <Field label="Display order" name="sortOrder" type="number" step="1" required defaultValue={preset?.sortOrder ?? 0} />
    {preset && <p className="notice">If the product has been referenced in customer requirements or delivery records, the server protects its name and packet size. Create a separate preset instead.</p>}
  </Editor>;
}
export function CataloguePage() {
  const { user } = useAuth();
  const [revision, reload] = useRevision();
  const [editor, setEditor] = useState(null);
  const [notice, setNotice] = useState('');
  const resource = useResource(`${path}?includeInactive=true`, revision);
  const items = resource.data?.items || [];
  function close() { setEditor(null); }
  function saved() { close(); setNotice('Catalogue updated.'); reload(); }
  return <main className="page stack management-page">
    <Link to="/owner" className="text-link">← Return to workspace</Link>
    <div className="section-heading"><div><h1>Milk product catalogue</h1><p className="muted">{user.workspaceName} · Shared by all booths in this workspace</p></div>
      <button className="primary" disabled={!resource.data} onClick={() => { setNotice(''); setEditor({ kind: 'edit' }); }}>Add packet preset</button></div>
    {notice && <p className="notice success" role="status">{notice}</p>}
    <ResourceState resources={[resource]} retry={reload}>
      <Directory columns={['Product', 'Packet size', 'Display order', 'Status', 'Actions']} rows={items.map(preset => ({ id: preset.id, cells: [
        <strong>{preset.productName}</strong>, `${preset.packSizeMl} ml`, preset.sortOrder, <ActiveBadge active={preset.active} retired={Boolean(preset.retiredAt)} />,
        preset.retiredAt ? <span className="muted small">Retained for history</span> : <div className="actions">
          <button onClick={() => setEditor({ kind: 'edit', preset })}>Edit</button>
          <button onClick={() => setEditor({ kind: 'status', preset })}>{preset.active ? 'Deactivate' : 'Reactivate'}</button>
          <button className="danger-text" onClick={() => setEditor({ kind: 'retire', preset })}>Retire</button></div>,
      ] }))} empty="No packet presets" />
    </ResourceState>
    {editor?.kind === 'edit' && <PresetEditor preset={editor.preset} onClose={close} onSaved={saved} />}
    {editor?.kind === 'status' && <Confirmation title={`${editor.preset.active ? 'Deactivate' : 'Reactivate'} packet preset?`}
      message={`${editor.preset.productName} · ${editor.preset.packSizeMl} ml. Current and future customer dependencies may prevent deactivation.`}
      path={`${path}/${editor.preset.id}`} body={{ active: !editor.preset.active }} onClose={close} onSaved={saved} />}
    {editor?.kind === 'retire' && <Confirmation title="Retire packet preset?" message={`Permanently retire ${editor.preset.productName} · ${editor.preset.packSizeMl} ml? This cannot be undone. Historical data remains intact, and the server checks current and future requirements.`}
      path={`${path}/${editor.preset.id}`} body={{ retired: true }} onClose={close} onSaved={saved} label="Retire preset" />}
  </main>;
}

export function SettingsPage() {
  const booth = useOutletContext();
  const { user } = useAuth();
  const [revision, reload] = useRevision();
  const integrity = useResource(boothApi(booth.id, 'integrity'), revision);
  return <main className="page stack management-page">
    <div><h1>Settings</h1><p className="muted">{user.workspaceName} · {booth.name}</p></div>
    <section className="surface stack"><h2>Workspace settings</h2>
      <div className="section-heading"><div><h3>Milk product catalogue</h3><p className="muted">Manage packet presets shared by all booths.</p></div><Link className="button primary" to="/owner/workspace/catalogue">Manage catalogue</Link></div>
      <div className="section-heading"><div><h3>Account security</h3><p className="muted">Change your password.</p></div><Link className="button" to="/owner/workspace/account">Change password</Link></div>
      <div className="section-heading"><div><h3>Booth management</h3><p className="muted">Manage booths in this workspace.</p></div><Link className="button" to="/owner/workspace">Manage booths</Link></div>
    </section>
    <section className="surface stack">
      <div className="section-heading"><div><h2>Data integrity</h2><p className="muted">Booth-scoped consistency checks for {booth.name}</p></div>
        <button type="button" onClick={reload}>Run checks</button></div>
      <ResourceState resources={[integrity]} retry={reload}>{() => <>
        <p className={`notice ${integrity.data.ok ? 'success' : 'error'}`} role="status">
          {integrity.data.ok ? 'All booth integrity checks passed.' : 'One or more booth integrity checks failed.'}
        </p>
        <Directory columns={['Check', 'Status', 'Failures']} rows={integrity.data.checks.map(check => ({ id: check.id, cells: [
          <div><strong>{check.id}</strong> · {check.name}</div>,
          <span className={`status ${check.passed ? 'matched' : 'mismatch'}`}>{check.passed ? 'Passed' : 'Failed'}</span>,
          check.failingCount,
        ] }))} empty="No integrity checks available" />
      </>}</ResourceState>
    </section>
  </main>;
}
