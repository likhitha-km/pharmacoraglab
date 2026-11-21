import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try { setMe(await api.get('/auth/me')); } catch { setMe({ user: null }); } finally { setLoading(false); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const value = {
    me, loading, refresh, setMe,
    user: me?.user || null,
    org: me?.activeOrg || null,
    can: (p) => !!me?.permissions?.includes(p),
    async login(body) { const d = await api.post('/auth/login', body); setMe(d); return d; },
    async signup(body) { const d = await api.post('/auth/signup', body); setMe(d); return d; },
    async logout() { await api.post('/auth/logout').catch(() => {}); setMe({ user: null }); },
    async switchOrg(orgId) { const d = await api.post('/auth/switch-org', { orgId }); setMe(d); return d; },
  };
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
