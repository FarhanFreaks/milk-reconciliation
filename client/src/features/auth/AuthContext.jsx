import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, actorHeaders, setApiActor } from '../../lib/api.js';
const AuthContext = createContext(null);
const AUTH_SYNC_KEY = 'dairytrack_auth_sync';

function broadcastAuthChange(userId) {
  try { localStorage.setItem(AUTH_SYNC_KEY, JSON.stringify({ userId: userId ?? null, at: Date.now() })); } catch { /* ignore */ }
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('dairytrack_auth');
      ch.postMessage({ userId: userId ?? null });
      ch.close();
    }
  } catch { /* ignore */ }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState({ state: 'loading', user: null, reauthRequired: false, actorMismatch: null });
  const activeUserIdRef = useRef(null);

  const refresh = useCallback(async (signal, { background = false } = {}) => {
    const expectedId = activeUserIdRef.current;
    try {
      const data = await api('/auth/me', {
        signal,
        headers: background ? { 'X-DairyTrack-Passive': '1' } : undefined,
      });
      if (expectedId !== activeUserIdRef.current) return;
      if (signal?.aborted) return;
      const nextId = data.user?.id ?? null;
      if (activeUserIdRef.current !== null && nextId !== activeUserIdRef.current) {
        setSession(prev => ({ ...prev, actorMismatch: 'Signed-in account changed in another tab. Refresh before saving.' }));
        return;
      }
      activeUserIdRef.current = nextId;
      setApiActor(nextId);
      setSession({ state: 'ready', ...data, reauthRequired: false, actorMismatch: null });
    } catch (error) {
      if (signal?.aborted || expectedId !== activeUserIdRef.current) return;
      if (error.status === 401) {
        if (activeUserIdRef.current !== null) {
          setSession(prev => ({ ...prev, reauthRequired: true }));
          return;
        }
        activeUserIdRef.current = null;
        setApiActor(null);
        setSession({ state: 'anonymous', user: null, expired: error.code === 'AUTH_SESSION_EXPIRED', reauthRequired: false, actorMismatch: null });
      } else if (!background && activeUserIdRef.current === null) {
        setSession({ state: 'error', user: null, error, reauthRequired: false, actorMismatch: null });
      }
      if (!signal) throw error;
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    function checkBackground() {
      if (activeUserIdRef.current !== null) refresh(undefined, { background: true }).catch(() => {});
    }
    function onVisibility() {
      if (document.visibilityState === 'visible') checkBackground();
    }
    function onStorage(event) {
      if (event.key === AUTH_SYNC_KEY) checkBackground();
    }
    let channel = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel('dairytrack_auth');
        channel.onmessage = () => checkBackground();
      } catch { /* ignore */ }
    }
    const timer = setInterval(checkBackground, 60000);
    window.addEventListener('focus', checkBackground);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', checkBackground);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisibility);
      channel?.close();
    };
  }, [refresh]);

  const handleApiError = useCallback(error => {
    if (error.status === 401) {
      if (activeUserIdRef.current !== null) {
        setSession(prev => ({ ...prev, reauthRequired: true }));
      } else {
        setSession({ state: 'anonymous', user: null, expired: true, reauthRequired: false, actorMismatch: null });
      }
    }
    if (error.status === 409 && error.code === 'SESSION_ACTOR_MISMATCH') {
      setSession(prev => ({ ...prev, actorMismatch: error.message || 'Signed-in account changed in another tab. Refresh before saving.' }));
    }
    if (error.code === 'PASSWORD_CHANGE_REQUIRED') refresh().catch(() => {});
  }, [refresh]);

  async function signIn(role, credentials) {
    const { user } = await api(`/auth/${role}/login`, { method: 'POST', body: credentials });
    activeUserIdRef.current = user.id;
    await refresh();
    broadcastAuthChange(activeUserIdRef.current);
  }
  async function changePassword(currentPassword, newPassword) {
    await api('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } });
    await refresh();
  }
  async function signOut() {
    try { await api('/auth/logout', { method: 'POST', headers: actorHeaders() }); }
    catch (error) { if (error.status !== 401) throw error; }
    activeUserIdRef.current = null;
    setApiActor(null);
    broadcastAuthChange(null);
    setSession({ state: 'anonymous', user: null, reauthRequired: false, actorMismatch: null });
  }
  function clearToLogin() {
    activeUserIdRef.current = null;
    setApiActor(null);
    setSession({ state: 'anonymous', user: null, expired: true, reauthRequired: false, actorMismatch: null });
  }
  return <AuthContext.Provider value={{ ...session, refresh, signIn, changePassword,
    signOut, clearToLogin, handleApiError }}>{children}</AuthContext.Provider>;
}
export function useAuth() { return useContext(AuthContext); }

export function SessionGuardBanner({ inDialog = false }) {
  const { actorMismatch, reauthRequired, refresh, clearToLogin } = useAuth();
  if (!actorMismatch && !reauthRequired) return null;
  return <div className={inDialog ? "stack" : "page narrow page-session-recovery"}>
    {actorMismatch && <div className="notice error" role="alert">
      <span>{actorMismatch}</span>
      <button type="button" onClick={() => window.location.reload()}>Refresh page</button>
    </div>}
    {reauthRequired && !actorMismatch && <div className="notice error" role="alert">
      <span>Your session expired. Sign in again in another tab, then click Retry, or go to sign-in.</span>
      <button type="button" onClick={() => refresh().catch(() => {})}>Retry session</button>
      <button type="button" onClick={() => { if (window.confirm('Leave this page and discard any unsaved changes to sign in?')) clearToLogin(); }}>Go to sign-in</button>
    </div>}
  </div>;
}
