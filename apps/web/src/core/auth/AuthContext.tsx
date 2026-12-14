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
  AuthUserSchema,
  isAdminRole,
  type AuthUser,
  type LoginInput,
  type UserRole,
} from '@hris/shared';
import { ApiClientError, apiClient, configureApiClient } from '../connection/apiClient';

const SESSION_STORAGE_KEY = 'absensipro.auth.session';
const EXPIRY_HINT_KEY = 'hris.auth.refreshAtExpiry';
const REFRESH_LEEWAY_SECONDS = 60;
export interface BrowserSession {
  user: AuthUser;
  expires_at: number;
}

function nowEpochSeconds(): number {
  return Math.floor(Date.now() / 1000);
}
function isSessionExpired(session: BrowserSession): boolean {
  return session.expires_at <= nowEpochSeconds();
}
function isSessionExpiringSoon(session: BrowserSession): boolean {
  return session.expires_at <= nowEpochSeconds() + REFRESH_LEEWAY_SECONDS;
}
async function withSessionLock<T>(task: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request('absensipro.auth.session', task);
  }
  return task();
}

export interface AuthContextValue {
  session: BrowserSession | null;
  user: AuthUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isBranchAdmin: boolean;
  isEmployee: boolean;
  hasRole: (...roles: UserRole[]) => boolean;
  login: (input: LoginInput) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<BrowserSession | null>;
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
  if (
    'satker' in raw ||
    raw.role === 'SUPER_ADMIN' ||
    raw.role === 'HRD' ||
    raw.role === 'EMPLOYEE'
  ) {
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
  const [session, setSession] = useState<BrowserSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const sessionRef = useRef<BrowserSession | null>(null);
  const refreshFlightRef = useRef<Promise<BrowserSession | null> | null>(null);
  const generation = useRef(0);
  const channelRef = useRef<BroadcastChannel | null>(null);

  const commitSession = useCallback(
    (next: BrowserSession | null) => {
      const previous = sessionRef.current;
      sessionRef.current = next;
      setSession(next);
      try {
        if (next) window.sessionStorage.setItem(EXPIRY_HINT_KEY, String(next.expires_at));
        else window.sessionStorage.removeItem(EXPIRY_HINT_KEY);
      } catch {
        /* Cookie authentication also works without web storage. */
      }
      if (
        !next ||
        previous?.user.id !== next.user.id ||
        previous?.user.role !== next.user.role ||
        previous?.user.region_id !== next.user.region_id
      )
        queryClient.clear();
    },
    [queryClient],
  );

  const refreshSession = useCallback((): Promise<BrowserSession | null> => {
    if (refreshFlightRef.current) return refreshFlightRef.current;
    const currentGeneration = generation.current;
    const pending = withSessionLock(async () => {
      try {
        const next = await apiClient.post<{ expires_at: number }>(
          '/auth/refresh',
          {},
          { skipAuth: true },
        );
        // skipAuth also prevents a recursive refresh when /me rejects the renewed session.
        const raw = await apiClient.get<AuthUser | RawV2User>('/auth/me', { skipAuth: true });
        const updated: BrowserSession = {
          expires_at: next.expires_at,
          user: AuthUserSchema.parse(normalizeUserIdentity(raw)),
        };
        if (!Number.isFinite(updated.expires_at)) throw new Error('Invalid session expiry');
        if (generation.current !== currentGeneration) return null;
        commitSession(updated);
        return updated;
      } catch (err) {
        if (
          generation.current === currentGeneration &&
          ((err instanceof ApiClientError && [400, 401, 403].includes(err.status)) ||
            (sessionRef.current && isSessionExpired(sessionRef.current)))
        )
          commitSession(null);
        return null;
      }
    }).finally(() => {
      refreshFlightRef.current = null;
    });
    refreshFlightRef.current = pending;
    return pending;
  }, [commitSession]);

  const logout = useCallback(async () => {
    // Keep the local session on network failure so logout can be retried honestly.
    await withSessionLock(() =>
      apiClient.post('/auth/logout', {}, { skipAuth: true, allowOffline: true }),
    );
    generation.current++;
    commitSession(null);
    channelRef.current?.postMessage('logout');
  }, [commitSession]);

  useEffect(() => {
    configureApiClient({
      getAccessToken: () => null,
      onUnauthorized: async () => Boolean(await refreshSession()),
    });
    // Never hydrate credentials or identity from the old browser-controlled session.
    try {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      /* Storage may be disabled. */
    }
    let active = true;
    const restore = async () => {
      let expiry = 0;
      try {
        expiry = Number(window.sessionStorage.getItem(EXPIRY_HINT_KEY));
      } catch {
        /* Fall back to cookie refresh. */
      }
      if (Number.isSafeInteger(expiry) && expiry > nowEpochSeconds() + REFRESH_LEEWAY_SECONDS) {
        const version = generation.current;
        try {
          const raw = await apiClient.get<AuthUser | RawV2User>('/auth/me', { skipAuth: true });
          const user = AuthUserSchema.parse(normalizeUserIdentity(raw));
          if (active && generation.current === version)
            commitSession({ user, expires_at: expiry });
          return;
        } catch (error) {
          if (!(error instanceof ApiClientError && error.status === 401)) return;
        }
        if (!active || generation.current !== version) return;
      }
      await refreshSession();
    };
    void restore().finally(() => {
      if (active) setIsLoading(false);
    });
    return () => {
      active = false;
    };
  }, [refreshSession, commitSession]);

  useEffect(() => {
    if (!session) return;
    const timer = window.setTimeout(
      () => {
        void refreshSession();
      },
      Math.max(5_000, (session.expires_at - REFRESH_LEEWAY_SECONDS - nowEpochSeconds()) * 1000),
    );
    return () => window.clearTimeout(timer);
  }, [session, refreshSession]);

  useEffect(() => {
    const channel =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('hris-auth') : null;
    channelRef.current = channel;
    if (channel)
      channel.onmessage = (event) => {
        // Notifications contain no credentials or profile data. Identity always comes from the API.
        generation.current++;
        commitSession(null);
        if (event.data === 'login') void refreshSession();
      };
    const onVisible = () => {
      if (
        document.visibilityState === 'visible' &&
        sessionRef.current &&
        isSessionExpiringSoon(sessionRef.current)
      ) {
        void refreshSession();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      channel?.close();
      channelRef.current = null;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [commitSession, refreshSession]);

  const login = useCallback(
    async (input: LoginInput): Promise<AuthUser> => {
      return withSessionLock(async () => {
        const raw = await apiClient.post<{ expires_at: number; user: RawV2User }>(
          '/auth/login',
          {
            email: input.identifier,
            password: input.password,
          },
          { skipAuth: true, lockKey: 'auth:login' },
        );
        const next: BrowserSession = {
          expires_at: raw.expires_at,
          user: AuthUserSchema.parse(normalizeUserIdentity(raw.user)),
        };
        if (!Number.isFinite(next.expires_at)) throw new Error('Invalid session expiry');
        generation.current++;
        commitSession(next);
        channelRef.current?.postMessage('login');
        return next.user;
      });
    },
    [commitSession],
  );

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    if (!sessionRef.current) return null;
    const currentGeneration = generation.current;
    const raw = await apiClient.get<AuthUser | RawV2User>('/auth/me');
    if (currentGeneration !== generation.current || !sessionRef.current) return null;
    const user = AuthUserSchema.parse(normalizeUserIdentity(raw));
    commitSession({ ...sessionRef.current, user });
    return user;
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
      isLoading,
      isAuthenticated: Boolean(!isLoading && session && user && !isSessionExpired(session)),
      isAdmin: Boolean(
        !isLoading && session && user && !isSessionExpired(session) && isAdminRole(user.role),
      ),
      isSuperAdmin: Boolean(
        !isLoading && session && user && !isSessionExpired(session) && user.role === 'super_admin',
      ),
      isBranchAdmin: Boolean(
        !isLoading && session && user && !isSessionExpired(session) && user.role === 'branch_admin',
      ),
      isEmployee: Boolean(
        !isLoading && session && user && !isSessionExpired(session) && user.role === 'employee',
      ),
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
