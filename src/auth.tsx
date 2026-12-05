import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from './api';
import type { ModuleId, StatusResult, TenantRole } from '../shared/catalog';

export interface Me {
  user: { id: string; email: string; name: string; role: string; mustChangePassword: boolean };
  impersonator: { email: string; name: string } | null;
  tenant: {
    id: string;
    name: string;
    plan: { id: string; name: string };
    status: StatusResult;
    expiresAt: string;
    modules: Record<ModuleId, boolean>;
    role: TenantRole;
  } | null;
}

interface AuthCtx {
  me: Me | null;
  loading: boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthCtx>(null!);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setMe(await api.get<Me>('/auth/me'));
    } catch {
      setMe(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    await api.post('/auth/logout').catch(() => {});
    setMe(null);
  }, []);

  useEffect(() => {
    refresh();
    const onLogout = () => setMe(null);
    window.addEventListener('flowdee:logout', onLogout);
    return () => window.removeEventListener('flowdee:logout', onLogout);
  }, [refresh]);

  return <Ctx.Provider value={{ me, loading, refresh, logout }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
