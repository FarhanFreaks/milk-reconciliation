import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../features/auth/AuthContext.jsx';
import { Brand } from '../../features/auth/LoginPage.jsx';
import ThemeControl from '../ui/ThemeControl.jsx';
import Icon from '../ui/Icon.jsx';
import Modal from '../ui/Modal.jsx';
import { ErrorNotice } from '../ui/States.jsx';

const ownerLinks = [
  ['dashboard', 'Dashboard', 'grid'], ['reconciliation', 'Reconciliation', 'check'],
  ['report', 'Monthly Report', 'report'], ['territories', 'Territories', 'grid'],
  ['linemen', 'Deliverymen', 'more'], ['customers', 'Customers', 'more'],
];
function AccountActions() {
  const { user, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => { setOpen(false); }, [location.pathname]);
  async function logout() {
    setBusy(true); setError(null);
    try { await signOut(); } catch (error) { setError(error); } finally { setBusy(false); }
  }
  return <><button className="icon-button account-trigger" onClick={() => setOpen(true)} aria-label="Account">
    <span className="avatar">{user.displayName.split(/\s+/).map(word => word[0]).slice(0, 2).join('').toUpperCase()}</span>
  </button>{open && <Modal title="Account" onClose={() => setOpen(false)} forced={busy}>
    <div className="stack"><div><strong>{user.displayName}</strong><p className="muted">{user.workspaceName} · {user.role === 'owner' ? 'Owner' : 'Deliveryman'}</p></div>
      <ErrorNotice error={error} />
      <Link className="button" to={user.role === 'owner' ? '/owner/workspace/account' : '/lineman/account'} onClick={() => setOpen(false)}>Change password</Link>
      <button disabled={busy} className="danger-text" onClick={logout}>{busy ? 'Signing out…' : 'Sign out'}</button></div>
  </Modal>}</>;
}
export function FocusedHeader() {
  return <header className="arctic-header focused-header"><Link to="/" className="brand-link"><Brand /></Link>
    <div className="actions"><ThemeControl /><AccountActions /></div></header>;
}
function Dock({ links, mobile = false, onMore }) {
  const nav = useRef(null);
  const indicator = useRef(null);
  const { pathname } = useLocation();
  useLayoutEffect(() => {
    const element = nav.current;
    function sync() {
      const active = element.querySelector('[aria-current="page"]');
      const target = mobile ? active?.querySelector('.dock-icon') : active;
      if (!target) { indicator.current.style.opacity = '0'; return; }
      const bounds = element.getBoundingClientRect();
      const rect = target.getBoundingClientRect();
      indicator.current.style.width = `${rect.width}px`;
      indicator.current.style.transform = `translateX(${rect.left - bounds.left}px)`;
      indicator.current.style.opacity = '1';
    }
    sync(); const observer = new ResizeObserver(sync); observer.observe(element);
    return () => observer.disconnect();
  }, [pathname, mobile, links.map(link => link[0]).join('|')]);
  return <nav ref={nav} className={mobile ? 'crystal-dock' : 'desktop-dock'} aria-label={mobile ? 'Mobile navigation' : 'Primary navigation'}>
    <span className="dock-indicator" ref={indicator} aria-hidden="true" />
    {links.map(([url, label, icon]) => url ? <NavLink key={label} to={url} end className="dock-link">
      {mobile && <span className="dock-icon"><Icon name={icon} /></span>}<span>{label}</span></NavLink> :
      <span key={label} className="dock-link unavailable" aria-disabled="true" title="Not available until a territory is assigned">{mobile && <span className="dock-icon"><Icon name={icon} /></span>}<span>{label}</span></span>)}
    {mobile && onMore && <button className="dock-link" onClick={onMore}><span className="dock-icon"><Icon name="more" /></span>More</button>}
  </nav>;
}
export function OwnerHeader({ booth, booths }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [more, setMore] = useState(false);
  const base = `/owner/booths/${booth.id}`;
  const links = ownerLinks.map(([path, label, icon]) => [`${base}/${path}`, label, icon]);
  const mobile = links.slice(0, 3).map(([url, label, icon], index) => [url, ['Dashboard', 'Reconcile', 'Reports'][index], icon]);
  return <><header className="arctic-header owner-header"><div className="header-inner">
    <Link to={base + '/dashboard'} className="brand-link"><Brand /></Link>
    <Dock links={links} />
    <div className="header-actions"><ThemeControl /><Link className="icon-button" to={`${base}/settings`} aria-label="Settings"><Icon name="settings" /></Link><AccountActions /></div>
    <div className="booth-context"><span className="muted">Workspace: <strong>{user.workspaceName}</strong></span>
      <label className="booth-switch">Booth <select value={String(booth.id)} onChange={event => {
        navigate(event.target.value === 'manage' ? '/owner/workspace' : `/owner/booths/${event.target.value}/dashboard`);
      }} aria-label="Select booth">
        {booths.map(item => <option key={item.id} value={item.id}>{item.name}{item.active ? '' : ' (inactive)'}</option>)}
        <option value="manage">Manage booths…</option></select></label></div>
  </div></header><Dock links={mobile} mobile onMore={() => setMore(true)} />
    {more && <Modal title="More" sheet onClose={() => setMore(false)}><div className="stack more-links">
      {links.slice(3).map(([url, label]) => <Link className="button" key={url} to={url} onClick={() => setMore(false)}>{label}</Link>)}
      <Link className="button" to={`${base}/settings`} onClick={() => setMore(false)}>Settings</Link>
      <Link className="button" to="/owner/workspace" onClick={() => setMore(false)}>Manage booths</Link>
    </div></Modal>}</>;
}
export function LinemanHeader({ territories }) {
  const { user, businessDate } = useAuth();
  const assigned = territories?.items[0];
  const roundPath = assigned ? `/lineman/round/${assigned.territoryId}/${businessDate}` : null;
  const links = [
    ['/lineman', 'Home', 'grid'],
    [roundPath ? `${roundPath}/absences` : null, 'Round', 'check'],
    [roundPath ? `${roundPath}/return` : null, 'Return', 'drop'],
    ['/lineman/history', 'History', 'report'],
  ];
  return <><header className="arctic-header owner-header"><div className="header-inner">
    <Link to="/lineman" className="brand-link"><Brand /></Link><Dock links={links} />
    <div className="header-actions"><ThemeControl /><AccountActions /></div>
    <div className="booth-context"><span>{user.workspaceName} · <strong>{user.boothName}</strong></span></div>
  </div></header><Dock links={links} mobile /></>;
}
