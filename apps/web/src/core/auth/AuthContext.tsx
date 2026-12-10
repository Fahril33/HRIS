import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AuthSessionSchema,
  isAdminRole,
  type AuthSession,
  type AuthUser,
  type LoginInput,
  type UserRole,
} from '@hris/shared';
import { ApiClientError, apiClient, configureApiClient } from '../connection/apiClient';

const SESSION_STORAGE_KEY = 'absensipro.auth.session';
const REFRESH_LEEWAY_SECONDS = 60;

function nowEpochSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function isSessionExpired(session: AuthSession): boolean {
  return session.expires_at <= nowEpochSeconds();
}

function isSessionExpiringSoon(session: AuthSession): boolean {
  return session.expires_at <= nowEpochSeconds() + REFRESH_LEEWAY_SECONDS;
}

function readStoredSession(): AuthSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = AuthSessionSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    if (isSessionExpired(parsed.data) && !parsed.data.refresh_token) {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

function writeStoredSession(session: AuthSession | null): void {
  try {
    if (!session) {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota errors in restricted webviews.
  }
}

export interface AuthContextValue {
  session: AuthSession | null;
  user: AuthUser | null;
  accessToken: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isBranchAdmin: boolean;
  isEmployee: boolean;
  hasRole: (...roles: UserRole[]) => boolean;
  login: (input: LoginInput) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<AuthSession | null>;
  refreshUser: () => Promise<AuthUser | null>;
}

interface RawV2User {
  id: string;
  nik?: string | null;
  employee_code?: string | null;
  full_name: string;
  email?: string | null;
  role: string;
  satker?: { id: string } | null;
}

function mapV2Role(role: string): UserRole {
  if (role === 'SUPER_ADMIN') return 'super_admin';
  if (role === 'HRD') return 'branch_admin';
  if (role === 'EMPLOYEE') return 'employee';
  if (role === 'super_admin' || role === 'branch_admin' || role === 'employee') {
    return role;
  }
  throw new Error(`Unsupported user role: ${role}`);
}

function normalizeUserIdentity(raw: AuthUser | RawV2User): AuthUser {
  if ('satker' in raw || raw.role === 'SUPER_ADMIN' || raw.role === 'HRD' || raw.role === 'EMPLOYEE') {
    const v2 = raw as RawV2User;
    return {
      id: v2.id,
      employee_code: v2.employee_code ?? v2.nik ?? '-',
      full_name: v2.full_name,
      email: v2.email ?? null,
      role: mapV2Role(v2.role),
      region_id: v2.satker?.id ?? null,
      work_location_id: v2.satker?.id ?? null,
    };
  }
  return raw as AuthUser;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<AuthSession | null>(() => readStoredSession());
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const sessionRef = useRef<AuthSession | null>(session);
  const refreshFlightRef = useRef<Promise<AuthSession | null> | null>(null);

  const commitSession = useCallback(
    (next: AuthSession | null) => {
      const prevUserId = sessionRef.current?.user.id ?? null;
      const prevRole = sessionRef.current?.user.role ?? null;
      sessionRef.current = next;
      setSession(next);
      writeStoredSession(next);
      if (!next || next.user.id !== prevUserId || next.user.role !== prevRole) {
        queryClient.clear();
      }
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    const token = sessionRef.current?.access_token;
    const refreshToken = sessionRef.current?.refresh_token;
    if (token) {
      await apiClient
        .post('/auth/logout', { refresh_token: refreshToken ?? '' }, { allowOffline: true })
        .catch(() => undefined);
    }
    commitSession(null);
  }, [commitSession]);

  const refreshSession = useCallback(async (): Promise<AuthSession | null> => {
    const current = sessionRef.current;
    if (!current?.refresh_token) {
      commitSession(null);
      return null;
    }

    if (refreshFlightRef.current) {
      return refreshFlightRef.current;
    }

    const promise = (async (): Promise<AuthSession | null> => {
      try {
        const next = await apiClient.post<
          AuthSession | { access_token: string; refresh_token: string; expires_in?: number }
        >(
          '/auth/refresh',
          { refresh_token: current.refresh_token },
          { skipAuth: true },
        );

        let updatedSession: AuthSession;
        if ('user' in next && next.user) {
          updatedSession = AuthSessionSchema.parse({
            ...next,
            user: normalizeUserIdentity(next.user),
          });
        } else {
          updatedSession = {
            access_token: next.access_token,
            refresh_token: next.refresh_token,
            expires_at: nowEpochSeconds() + ('expires_in' in next ? (next.expires_in ?? 900) : 900),
            user: current.user,
          };
        }

        commitSession(updatedSession);

        // Sync fresh user profile/role from /auth/me after token refresh
        try {
          const freshRaw = await apiClient.get<AuthUser | RawV2User>('/auth/me');
          const synced: AuthSession = { ...updatedSession, user: normalizeUserIdentity(freshRaw) };
          commitSession(synced);
          return synced;
        } catch (meErr) {
          if (meErr instanceof ApiClientError && (meErr.status === 401 || meErr.status === 403)) {
            commitSession(null);
            return null;
          }
          return updatedSession;
        }
      } catch (err) {
        if (
          (err instanceof ApiClientError && (err.status === 400 || err.status === 401 || err.status === 403 || err.status === 404)) ||
          isSessionExpired(current)
        ) {
          commitSession(null);
        }
        return null;
      } finally {
        refreshFlightRef.current = null;
      }
    })();

    refreshFlightRef.current = promise;
    return promise;
  }, [commitSession]);

  useEffect(() => {
    configureApiClient({
      getAccessToken: () => sessionRef.current?.access_token ?? null,
      onUnauthorized: async () => {
        const renewed = await refreshSession();
        if (!renewed) {
          commitSession(null);
        }
        return renewed?.access_token ?? null;
      },
    });
  }, [commitSession, refreshSession]);

  useEffect(() => {
    let active = true;

    async function hydrate() {
      const stored = sessionRef.current;
      if (!stored) {
        if (active) setIsLoading(false);
        return;
      }

      if (isSessionExpiringSoon(stored)) {
        const renewed = await refreshSession();
        if (!renewed && isSessionExpired(stored)) {
          commitSession(null);
        }
      } else {
        try {
          const freshRaw = await apiClient.get<AuthUser | RawV2User>('/auth/me');
          if (active && sessionRef.current) {
            commitSession({ ...sessionRef.current, user: normalizeUserIdentity(freshRaw) });
          }
        } catch (err) {
          if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
            commitSession(null);
          }
        }
      }

      if (active) setIsLoading(false);
    }

    void hydrate();
    return () => {
      active = false;
    };
  }, [commitSession, refreshSession]);

  useEffect(() => {
    if (!session) return;
    const msUntilRefresh = Math.max(5_000, (session.expires_at - REFRESH_LEEWAY_SECONDS - nowEpochSeconds()) * 1000);
    const timer = window.setTimeout(() => {
      void refreshSession();
    }, msUntilRefresh);
    return () => window.clearTimeout(timer);
  }, [session, refreshSession]);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== SESSION_STORAGE_KEY) return;
      const next = readStoredSession();
      sessionRef.current = next;
      setSession(next);
      if (!next) {
        queryClient.clear();
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [queryClient]);

  const login = useCallback(
    async (input: LoginInput): Promise<AuthUser> => {
      const payload = {
        email: input.identifier,
        password: input.password,
      };
      const raw = await apiClient.post<
        | AuthSession
        | {
            tokens: { access_token: string; refresh_token: string; expires_in: number };
            user: RawV2User;
          }
      >('/auth/login', payload, {
        skipAuth: true,
        lockKey: 'auth:login',
      });

      let normalized: AuthSession;
      if ('tokens' in raw) {
        normalized = {
          access_token: raw.tokens.access_token,
          refresh_token: raw.tokens.refresh_token,
          expires_at: Math.floor(Date.now() / 1000) + (raw.tokens.expires_in || 900),
          user: normalizeUserIdentity(raw.user),
        };
      } else {
        normalized = AuthSessionSchema.parse({
          ...raw,
          user: normalizeUserIdentity(raw.user),
        });
      }

      commitSession(normalized);
      return normalized.user;
    },
    [commitSession],
  );

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    if (!sessionRef.current) return null;
    const raw = await apiClient.get<AuthUser | RawV2User>('/auth/me');
    const freshUser = normalizeUserIdentity(raw);
    commitSession({ ...sessionRef.current, user: freshUser });
    return freshUser;
  }, [commitSession]);

  const user = session?.user ?? null;

  const hasRole = useCallback(
    (...roles: UserRole[]) => {
      if (!session || !user || isSessionExpired(session)) return false;
      return roles.includes(user.role);
    },
    [session, user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user,
      accessToken: session?.access_token ?? null,
      isLoading,
      isAuthenticated: Boolean(!isLoading && session && user && !isSessionExpired(session)),
      isAdmin: Boolean(!isLoading && session && user && !isSessionExpired(session) && isAdminRole(user.role)),
      isSuperAdmin: Boolean(!isLoading && session && user && !isSessionExpired(session) && user.role === 'super_admin'),
      isBranchAdmin: Boolean(!isLoading && session && user && !isSessionExpired(session) && user.role === 'branch_admin'),
      isEmployee: Boolean(!isLoading && session && user && !isSessionExpired(session) && user.role === 'employee'),
      hasRole,
      login,
      logout,
      refreshSession,
      refreshUser,
    }),
    [session, user, isLoading, hasRole, login, logout, refreshSession, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus dipanggil di dalam AuthProvider');
  }
  return ctx;
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="w-8 h-8 rounded-full border-2 border-accent border-t-transparent animate-spin" />
          <p className="font-label text-label-md text-outline">Memuat sesi pengguna...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <>{children}</>;
}

export function RequireRole({
  roles,
  children,
}: {
  roles: readonly UserRole[];
  children: ReactNode;
}) {
  const { user, isLoading, isAuthenticated } = useAuth();

  if (isLoading) {
    return null;
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  if (!roles.includes(user.role)) {
    const fallback = isAdminRole(user.role) ? '/admin/dashboard' : '/m/absen';
    return <Navigate to={fallback} replace />;
  }

  return <>{children}</>;
}
