import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Auth, setToken } from './api.js';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const { user: me } = await Auth.me();
        if (!cancelled) setUser(me);
      } catch {
        // Not signed in — find out whether this is a fresh install.
        try {
          const { needsBootstrap: fresh } = await Auth.bootstrapStatus();
          if (!cancelled) setNeedsBootstrap(fresh);
        } catch { /* API unreachable; the login screen will surface it */ }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, []);

  const login = useCallback(async (email, password) => {
    const { user: me, token } = await Auth.login({ email, password });
    setToken(token);
    setUser(me);
    return me;
  }, []);

  const bootstrap = useCallback(async (payload) => {
    const { user: me, token } = await Auth.bootstrap(payload);
    setToken(token);
    setUser(me);
    setNeedsBootstrap(false);
    return me;
  }, []);

  const logout = useCallback(async () => {
    try { await Auth.logout(); } catch { /* clear locally regardless */ }
    setToken(null);
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, loading, needsBootstrap, login, logout, bootstrap }),
    [user, loading, needsBootstrap, login, logout, bootstrap]
  );

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>.');
  return ctx;
}

const RANK = { viewer: 0, manager: 1, admin: 2, owner: 3 };

/** Role gate for UI affordances — the server enforces this independently. */
export function useCan(minRole) {
  const { user } = useAuth();
  return (RANK[user?.role] ?? -1) >= (RANK[minRole] ?? 99);
}
