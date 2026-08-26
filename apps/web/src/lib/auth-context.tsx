import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { apiGet, apiPost } from '../lib/api-client';

interface AuthUser {
  id: string;
  name: string;
  email: string;
  organization: { id: string; name: string; slug: string; plan: string; currency: string };
  role: string;
}

interface AuthState {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (input: { email: string; password: string; name: string; organizationName: string }) => Promise<void>;
  logout: () => void;
  switchOrganization: (organizationId: string) => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchMe = useCallback(async () => {
    try {
      const me = await apiGet<AuthUser>('/auth/me');
      setUser(me);
    } catch {
      localStorage.removeItem('bos_access_token');
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('bos_access_token');
    if (token) {
      fetchMe();
    } else {
      setLoading(false);
    }
  }, [fetchMe]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await apiPost<{ accessToken: string }>('/auth/login', { email, password });
      localStorage.setItem('bos_access_token', res.accessToken);
      await fetchMe();
    },
    [fetchMe],
  );

  const register = useCallback(
    async (input: { email: string; password: string; name: string; organizationName: string }) => {
      const res = await apiPost<{ accessToken: string }>('/auth/register', input);
      localStorage.setItem('bos_access_token', res.accessToken);
      await fetchMe();
    },
    [fetchMe],
  );

  const logout = useCallback(() => {
    apiPost('/auth/logout').catch(() => {});
    localStorage.removeItem('bos_access_token');
    setUser(null);
  }, []);

  const switchOrganization = useCallback(
    async (organizationId: string) => {
      const res = await apiPost<{ accessToken: string }>('/auth/switch-organization', { organizationId });
      localStorage.setItem('bos_access_token', res.accessToken);
      await fetchMe();
    },
    [fetchMe],
  );

  const value = useMemo<AuthState>(
    () => ({ user, loading, login, register, logout, switchOrganization }),
    [user, loading, login, register, logout, switchOrganization],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
