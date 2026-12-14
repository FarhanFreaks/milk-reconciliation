import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';
import ThemeControl from '../../components/ui/ThemeControl.jsx';
import Icon from '../../components/ui/Icon.jsx';
import { ErrorNotice } from '../../components/ui/States.jsx';
import Modal from '../../components/ui/Modal.jsx';

export function Brand() {
  return <span className="brand"><span className="brand-mark"><Icon name="drop" size={24} /></span>DairyTrack</span>;
}
function PasswordField({ label, value, setValue, autoComplete, invalid, error }) {
  const [visible, setVisible] = useState(false);
  return <label className="field">{label}
    <span className="password-wrap"><input type={visible ? 'text' : 'password'}
      autoComplete={autoComplete} value={value} onChange={event => setValue(event.target.value)}
      placeholder={label} aria-invalid={invalid || undefined} required />
      <button type="button" className="password-toggle" aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
        aria-pressed={visible} onClick={() => setVisible(!visible)}><Icon name={visible ? 'eyeOff' : 'eye'} /></button>
    </span>{error && <span className="field-error">{error}</span>}
  </label>;
}
export function PasswordChange({ forced = false }) {
  const { changePassword, signOut, user, handleApiError } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  async function submit(event) {
    event.preventDefault(); setError(null); setDone(false);
    if ([...next].length < 8 || [...next].length > 72 || next === current || next.toLowerCase() === user.username.toLowerCase()) {
      setError(new Error('New password must be 8 to 72 characters and different from your current password and username.')); return;
    }
    if (next !== confirmation) { setError(new Error('New password and confirmation do not match.')); return; }
    setBusy(true);
    try { await changePassword(current, next); setCurrent(''); setNext(''); setConfirmation(''); setDone(true); }
    catch (error) { handleApiError(error); setError(error); } finally { setBusy(false); }
  }
  async function logout() { setBusy(true); try { await signOut(); } catch (error) { handleApiError(error); setError(error); } finally { setBusy(false); } }
  const content = <><p className="muted">{forced ? 'Set a new password before opening your workspace.' : 'Update your account password.'}</p>
    <ErrorNotice error={error} />{done && <p role="status" className="notice success">Password updated.</p>}
    <form className="stack" onSubmit={submit}>
      <fieldset disabled={busy} className="stack bare-fieldset">
        <PasswordField label="Current password" value={current} setValue={setCurrent} autoComplete="current-password" />
        <PasswordField label="New password" value={next} setValue={setNext} autoComplete="new-password" />
        <PasswordField label="Confirm new password" value={confirmation} setValue={setConfirmation} autoComplete="new-password" />
        <button className="primary" type="submit">{busy ? 'Updating…' : 'Update password'}</button>
        {forced && <button type="button" onClick={logout}>Sign out</button>}
      </fieldset>
    </form></>;
  return forced ? <Modal title="Change password required" forced>{content}</Modal> : <section className="surface stack"><h2>Change password</h2>{content}</section>;
}
export default function LoginPage({ role }) {
  const { user, signIn, expired } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const owner = role === 'owner';
  if (user?.mustChangePassword && user.role !== role) return <Navigate replace to={`/${user.role}/login`} />;
  if (user && !user.mustChangePassword) return <Navigate replace to={user.role === 'owner' ? '/owner' : '/lineman'} />;
  async function submit(event) {
    event.preventDefault(); setError(null);
    const missing = { username: !username.trim(), password: !password };
    setErrors(missing);
    if (missing.username || missing.password) return;
    setBusy(true);
    try { await signIn(role, { username: username.trim(), password }); setPassword(''); }
    catch (error) { setError(error.status === 401 ? new Error('Wrong username or password.') : error); }
    finally { setBusy(false); }
  }
  return <div className="auth-background"><div className="auth-utility"><ThemeControl /></div>
    <main className="auth-main"><div className="auth-column"><Brand />
      <article className="surface auth-card stack">
        <div><div className="section-heading"><h1>{owner ? 'Owner sign-in' : 'Deliveryman sign-in'}</h1>
          <span className="role-chip">{owner ? 'Owner' : 'Route'}</span></div>
          <p className="muted">{owner ? 'Manage your milk delivery operations.' : 'Access your daily delivery round.'}</p></div>
        {expired && <div className="notice" role="status">Your session has expired. Please sign in again.</div>}
        <ErrorNotice error={error} />
        <form className="stack" onSubmit={submit} noValidate>
          <fieldset disabled={busy || Boolean(user)} className="bare-fieldset stack">
            <label className="field">Username<input autoComplete="username" autoCapitalize="none" spellCheck={false}
              value={username} onChange={event => { setUsername(event.target.value); setErrors(old => ({...old, username: false})); setError(null); }}
              placeholder="Enter username" aria-invalid={errors.username || undefined} required />
              {errors.username && <span className="field-error">Username is required.</span>}</label>
            <PasswordField label="Password" autoComplete="current-password" value={password}
              setValue={value => { setPassword(value); setErrors(old => ({...old, password: false})); setError(null); }}
              invalid={errors.password} error={errors.password ? 'Password is required.' : null} />
            <button className="primary" type="submit" aria-busy={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          </fieldset>
        </form>
        <p className="auth-help muted">Forgot your password? Contact the {owner ? 'administrator' : 'owner'}.</p>
        <Link className="alternate-portal" to={owner ? '/lineman/login' : '/owner/login'}>{owner ? 'Deliveryman sign-in' : 'Owner sign-in'}</Link>
      </article>
    </div></main>{user?.mustChangePassword && <PasswordChange forced />}
  </div>;
}
