import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { api, boothApi } from '../../lib/api.js';
import { useResource } from '../../lib/useResource.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { ActiveBadge, Confirmation, DateRange, Directory, Editor, Field, ResourceState, SelectField, useRevision } from './ManagementUI.jsx';

export function TerritoriesPage() {
  const booth = useOutletContext();
  const [revision, reload] = useRevision();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [editor, setEditor] = useState(null);
  const path = boothApi(booth.id, 'territories');
  const resource = useResource(`${path}?includeInactive=true`, revision);
  const territories = resource.data?.items || [];
  const filtered = territories.filter(territory => territory.name.toLowerCase().includes(search.trim().toLowerCase()) &&
    (status === 'all' || territory.active === (status === 'active')));
  function saved() { setEditor(null); reload(); }
  const close = () => setEditor(null);
  return <main className="page stack management-page">
    <div className="section-heading"><div><h1>Territories</h1><p className="muted">{booth.name} · Manage delivery territories</p></div>
      <button className="primary" disabled={!booth.active || !resource.data} onClick={() => setEditor({ kind: 'name' })}>Add territory</button></div>
    {!booth.active && <p className="notice">Inactive booth. Current master-data operations are unavailable; use historical reports.</p>}
    <ResourceState resources={[resource]} retry={reload}>
      <div className="management-filters"><Field label="Search territories" value={search} onChange={event => setSearch(event.target.value)} />
        <SelectField label="Status" value={status} onChange={event => setStatus(event.target.value)} options={statusOptions} /></div>
      <p className="muted small">{territories.filter(item => item.active).length} active territories · {filtered.length} shown</p>
      <Directory columns={['Territory', 'Deliveryman', 'Customers', 'Status', 'Actions']} rows={filtered.map(territory => ({ id: territory.id, cells: [
        <strong>{territory.name}</strong>, territory.currentLineman?.displayName || 'Unassigned', territory.activeCustomerCount,
        <ActiveBadge active={territory.active} />, <div className="actions"><button disabled={!booth.active} onClick={() => setEditor({ kind: 'name', territory })}>Rename</button>
          <button disabled={!booth.active} onClick={() => setEditor({ kind: 'status', territory })}>{territory.active ? 'Deactivate' : 'Reactivate'}</button></div>,
      ] }))} empty="No matching territories" />
    </ResourceState>
    {editor?.kind === 'name' && <Editor title={editor.territory ? 'Rename territory' : 'Add territory'} onClose={close} onSaved={saved}
      submit={form => api(editor.territory ? `${path}/${editor.territory.id}` : path, { method: editor.territory ? 'PATCH' : 'POST', body: { name: form.get('name').trim() } })}>
      <Field label="Territory name" name="name" defaultValue={editor.territory?.name || ''} required maxLength={60} autoFocus />
    </Editor>}
    {editor?.kind === 'status' && <Confirmation title={`${editor.territory.active ? 'Deactivate' : 'Reactivate'} territory?`}
      message={editor.territory.active ? `Deactivate ${editor.territory.name}? Current assignments may be ended; historical records are retained.` : `Reactivate ${editor.territory.name}? Assign a deliveryman if needed.`}
      path={`${path}/${editor.territory.id}`} body={{ active: !editor.territory.active }} onClose={close} onSaved={saved} />}
  </main>;
}

export const statusOptions = [{ value: 'all', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }];
const asOptions = (items, label) => items.map(item => ({ value: item.id, label: item[label] }));
const linemanOptions = items => items.map(item => ({ value: item.id, label: `${item.displayName} (${item.username})` }));

function LinemanEditor({ editor, path, onClose, onSaved }) {
  const account = editor.account;
  const reset = editor.kind === 'reset';
  const create = editor.kind === 'add';
  const title = reset ? 'Reset temporary password' : create ? 'Add deliveryman' : 'Edit deliveryman';
  return <Editor title={title} onClose={onClose} onSaved={onSaved} submit={form => {
    const temporaryPassword = form.get('temporaryPassword');
    if (create || reset) {
      if (temporaryPassword !== form.get('confirmPassword')) throw new Error('Passwords do not match.');
      if ([...temporaryPassword].length < 8 || [...temporaryPassword].length > 72) throw new Error('Use 8 to 72 characters.');
    }
    if (reset) return api(`${path}/${account.id}/reset-password`, { method: 'POST', body: { temporaryPassword } });
    const displayName = form.get('displayName').trim();
    return api(create ? path : `${path}/${account.id}`, { method: create ? 'POST' : 'PATCH',
      body: create ? { displayName, username: form.get('username').trim(), temporaryPassword } : { displayName } });
  }}>
    {reset && <p>Reset password for {account.displayName}. Existing sessions will end and the first login will require a password change.</p>}
    {!reset && <Field label="Display name" name="displayName" required maxLength={60} defaultValue={account?.displayName || ''} />}
    {create && <Field label="Username" name="username" autoComplete="off" required minLength={3} maxLength={40} pattern="[A-Za-z0-9][A-Za-z0-9_.\-]*" />}
    {!create && !reset && <p className="muted">Username: {account.username} (unchanged)</p>}
    {(create || reset) && <><Field label="Temporary password" name="temporaryPassword" type="password" autoComplete="new-password" required />
      <Field label="Confirm temporary password" name="confirmPassword" type="password" autoComplete="new-password" required /></>}
  </Editor>;
}

function AssignmentEditor({ editor, path, territories, linemen, today, onClose, onSaved }) {
  const assignment = editor.assignment;
  return <Editor title={assignment ? 'Edit assignment dates' : 'Assign territory'} onClose={onClose} onSaved={onSaved}
    submit={form => {
      const effectiveFrom = form.get('effectiveFrom');
      if (assignment) return api(`${path}/${assignment.id}`, { method: 'PATCH', body: { effectiveFrom, effectiveTo: form.get('effectiveTo') || null } });
      return api(path, { method: 'POST', body: { territoryId: Number(form.get('territoryId')), linemanUserId: Number(form.get('linemanUserId')), effectiveFrom } });
    }}>
    {assignment ? <p>{territories.find(item => item.id === assignment.territoryId)?.name} · {linemen.find(item => item.id === assignment.linemanUserId)?.displayName}</p> : <>
      <SelectField label="Deliveryman" name="linemanUserId" required defaultValue={editor.account?.id || ''} placeholder="Select deliveryman" options={linemanOptions(linemen.filter(item => item.active))} />
      <SelectField label="Territory" name="territoryId" required defaultValue="" placeholder="Select territory" options={asOptions(territories.filter(item => item.active), 'name')} />
      <p className="muted small">A reassignment closes the previous interval only if it preserves existing rounds.</p>
    </>}
    <Field label="Effective from" name="effectiveFrom" type="date" required defaultValue={assignment?.effectiveFrom || today} />
    {assignment && <Field label="Effective to (inclusive, optional)" name="effectiveTo" type="date" defaultValue={assignment.effectiveTo || ''} />}
  </Editor>;
}

export function LinemenPage() {
  const booth = useOutletContext();
  const { businessDate } = useAuth();
  const [revision, reload] = useRevision();
  const [editor, setEditor] = useState(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [selected, setSelected] = useState('');
  const path = boothApi(booth.id, 'linemen');
  const assignmentPath = boothApi(booth.id, 'territory-assignments');
  const accounts = useResource(`${path}?includeInactive=true`, revision);
  const territoryResource = useResource(boothApi(booth.id, 'territories?includeInactive=true'), revision);
  const assignmentResource = useResource(assignmentPath, revision);
  const linemen = accounts.data?.items || [];
  const territories = territoryResource.data?.items || [];
  const filtered = linemen.filter(account => `${account.displayName} ${account.username}`.toLowerCase().includes(search.trim().toLowerCase()) &&
    (status === 'all' || account.active === (status === 'active')));
  const history = (assignmentResource.data?.items || []).filter(item => !selected || String(item.linemanUserId) === selected);
  const close = () => setEditor(null);
  function saved() { close(); reload(); }
  return <main className="page stack management-page">
    <div className="section-heading"><div><h1>Deliverymen</h1><p className="muted">{booth.name} · Accounts and assignments</p></div><button className="primary" disabled={!booth.active || !accounts.data} onClick={() => setEditor({ kind: 'add' })}>Add deliveryman</button></div>
    {!booth.active && <p className="notice">Inactive booth. Current master-data operations are unavailable; use historical reports.</p>}
    <ResourceState resources={[accounts, territoryResource, assignmentResource]} retry={reload}>
      <div className="management-filters"><Field label="Search deliverymen" value={search} onChange={event => setSearch(event.target.value)} />
        <SelectField label="Status" options={statusOptions} value={status} onChange={event => setStatus(event.target.value)} /></div>
      <Directory columns={['Deliveryman', 'Territory', 'Status', 'Actions']} rows={filtered.map(account => ({ id: account.id, cells: [
        <div><strong>{account.displayName}</strong><p className="muted small">{account.username}</p></div>,
        account.territories.map(territory => territory.name).join(', ') || 'Unassigned', <ActiveBadge active={account.active} />,
        <div className="actions"><button disabled={!booth.active} onClick={() => setEditor({ kind: 'edit', account })}>Edit</button>
          <button disabled={!booth.active} onClick={() => setEditor({ kind: 'reset', account })}>Reset password</button>
          <button disabled={!booth.active || !account.active} onClick={() => setEditor({ kind: 'assign', account })}>Assign</button>
          <button disabled={!booth.active} onClick={() => setEditor({ kind: 'status', account })}>{account.active ? 'Deactivate' : 'Reactivate'}</button>
          <button onClick={() => setSelected(String(account.id))}>History</button></div>,
      ] }))} empty="No matching deliverymen" />
      <div className="section-heading"><h2>Assignment history</h2><button disabled={!booth.active} onClick={() => setEditor({ kind: 'assign' })}>Assign territory</button></div>
      <SelectField label="Deliveryman" value={selected} onChange={event => setSelected(event.target.value)} placeholder="All deliverymen" options={linemanOptions(linemen)} />
      <Directory columns={['Deliveryman', 'Territory', 'Effective period', 'Actions']} rows={history.map(assignment => {
        const account = linemen.find(item => item.id === assignment.linemanUserId);
        const linemanLabel = account ? `${account.displayName} (${account.username})` : assignment.linemanUsername ? `${assignment.linemanName} (${assignment.linemanUsername})` : 'Unavailable';
        return { id: assignment.id, cells: [
          linemanLabel,
          territories.find(territory => territory.id === assignment.territoryId)?.name || 'Unavailable',
          <DateRange from={assignment.effectiveFrom} to={assignment.effectiveTo} />,
          <button disabled={!booth.active} onClick={() => setEditor({ kind: 'assign', assignment })}>Edit dates</button>,
        ] };
      })} empty="No assignments" />
    </ResourceState>
    {editor && ['add', 'edit', 'reset'].includes(editor.kind) && <LinemanEditor editor={editor} path={path} onClose={close} onSaved={saved} />}
    {editor?.kind === 'assign' && <AssignmentEditor editor={editor} path={assignmentPath} territories={territories} linemen={linemen} today={businessDate} onClose={close} onSaved={saved} />}
    {editor?.kind === 'status' && <Confirmation title={`${editor.account.active ? 'Deactivate' : 'Reactivate'} account?`} message={editor.account.active ? `Deactivate ${editor.account.displayName}? Current assignment will end where permitted, and existing sessions will be revoked.` : `Reactivate ${editor.account.displayName}? Assign a territory separately.`}
      path={`${path}/${editor.account.id}`} body={editor.account.active ? { active: false, confirm: true } : { active: true }} onClose={close} onSaved={saved} />}
  </main>;
}
