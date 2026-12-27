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
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw, WifiOff } from 'lucide-react';
import {
  AuthUserSchema,
  isAdminRole,
  type AuthUser,
  type LoginInput,
  type UserRole,
} from '@hris/shared';
import { ApiClientError, apiClient, configureApiClient, withInFlightLock } from '../connection/apiClient';
import { clearAllFormDrafts } from '../storage/formDraftCache';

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
const SESSION_LOCK_TIMEOUT_MS = 20_000;

async function withSessionLock<T>(task: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), SESSION_LOCK_TIMEOUT_MS);
    try {
      return await navigator.locks.request(
        'absensipro.auth.session',
        { signal: ctrl.signal },
        async () => {
          window.clearTimeout(timer);
          return task();
        },
      );
    } finally {
      window.clearTimeout(timer);
    }
  }
  return task();
}

function isOfflineOrNetworkFailure(err: unknown): boolean {
  if (err instanceof ApiClientError) {
    if (err.status >= 400 && err.status < 500) return false;
    if (
      err.status === 0 ||
      err.code === 'OFFLINE' ||
      err.code === 'OFFLINE_BLOCKED' ||
      err.code === 'NETWORK_ERROR' ||
      err.code === 'TIMEOUT'
    ) {
      return true;
    }
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  return err instanceof TypeError;
}

function isTransientServerFailure(err: unknown): boolean {
  return err instanceof ApiClientError && err.status >= 500 && err.status < 600;
}

export type SessionUnavailableKind = 'offline' | 'server_error' | null;

export interface AuthContextValue {
  session: BrowserSession | null;
  user: AuthUser | null;
  isLoading: boolean;
  isSessionOffline: boolean;
  sessionUnavailableKind: SessionUnavailableKind;
  isRetryingSession: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isBranchAdmin: boolean;
  isEmployee: boolean;
  hasRole: (...roles: UserRole[]) => boolean;
  login: (input: LoginInput) => Promise<AuthUser>;
  logout: (options?: { forceLocalClear?: boolean }) => Promise<void>;
  refreshSession: () => Promise<BrowserSession | null>;
  retrySessionRestore: () => Promise<void>;
  refreshUser: () => Promise<AuthUser | null>;
}

interface RawV2User {
  id: string;
  nik?: string | null;
  employee_code?: string | null;
  full_name: string;
  email?: string | null;
  avatar_url?: string | null;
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
      avatar_url: v2.avatar_url ?? null,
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
  const [sessionUnavailableKind, setSessionUnavailableKind] = useState<SessionUnavailableKind>(null);
  const [isRetryingSession, setIsRetryingSession] = useState(false);
  const isSessionOffline = sessionUnavailableKind !== null;
  const sessionRef = useRef<BrowserSession | null>(null);
  const refreshFlightRef = useRef<Promise<BrowserSession | null> | null>(null);
  const generation = useRef(0);
  const channelRef = useRef<BroadcastChannel | null>(null);

  const commitSession = useCallback(
    (next: BrowserSession | null) => {
      const previous = sessionRef.current;
      sessionRef.current = next;
      setSession(next);
      setSessionUnavailableKind(null);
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
      ) {
        queryClient.clear();
        if (!next || (previous && previous.user.id !== next.user.id)) {
          clearAllFormDrafts();
        }
      }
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
        if (generation.current === currentGeneration) {
          if (isOfflineOrNetworkFailure(err)) {
            setSessionUnavailableKind('offline');
          } else if (isTransientServerFailure(err)) {
            setSessionUnavailableKind('server_error');
          } else if (
            (err instanceof ApiClientError && [400, 401, 403].includes(err.status)) ||
            (sessionRef.current && isSessionExpired(sessionRef.current))
          ) {
            setSessionUnavailableKind(null);
            commitSession(null);
          }
        }
        return null;
      }
    }).finally(() => {
      if (refreshFlightRef.current === pending) {
        refreshFlightRef.current = null;
      }
    });
    refreshFlightRef.current = pending;
    return pending;
  }, [commitSession]);

  const logout = useCallback(
    async (options?: { forceLocalClear?: boolean }) => {
      try {
        await withSessionLock(() =>
          apiClient.post('/auth/logout', {}, { skipAuth: true, allowOffline: true, lockKey: 'auth:logout' }),
        );
      } catch (err) {
        if (!options?.forceLocalClear) {
          // Keep the local session on network failure so normal logout can be retried honestly.
          throw err;
        }
      }
      generation.current++;
      commitSession(null);
      channelRef.current?.postMessage('logout');
    },
    [commitSession],
  );

  const runSessionRestore = useCallback(async () => {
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
        if (generation.current === version) {
          commitSession({ user, expires_at: expiry });
        }
        return;
      } catch (error) {
        if (isOfflineOrNetworkFailure(error)) {
          if (generation.current === version) setSessionUnavailableKind('offline');
          return;
        }
        if (isTransientServerFailure(error)) {
          if (generation.current === version) setSessionUnavailableKind('server_error');
          return;
        }
        if (!(error instanceof ApiClientError && error.status === 401)) return;
      }
      if (generation.current !== version) return;
    }
    await refreshSession();
  }, [commitSession, refreshSession]);

  const retrySessionRestore = useCallback(async () => {
    setIsRetryingSession(true);
    try {
      await runSessionRestore();
    } finally {
      setIsRetryingSession(false);
    }
  }, [runSessionRestore]);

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
    void runSessionRestore().finally(() => {
      if (active) setIsLoading(false);
    });
    return () => {
      active = false;
    };
  }, [refreshSession, runSessionRestore]);

  // Automatically recover an offline cold-start or expired-offline session when connectivity returns.
  useEffect(() => {
    if (!isSessionOffline || (session && !isSessionExpired(session))) return;
    const handleOnline = () => {
      void retrySessionRestore();
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [isSessionOffline, session, retrySessionRestore]);

  useEffect(() => {
    if (!session) return;
    const secondsUntilRefresh = session.expires_at - REFRESH_LEEWAY_SECONDS - nowEpochSeconds();
    // Guard against tight 5s refresh loops caused by clock skew or short token TTLs.
    const delayMs = secondsUntilRefresh <= 0 ? 30_000 : Math.max(5_000, secondsUntilRefresh * 1000);
    const timer = window.setTimeout(() => {
      void refreshSession();
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [session, refreshSession]);

  useEffect(() => {
    let channel: BroadcastChannel | null = null;
    try {
      channel =
        typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('hris-auth') : null;
    } catch {
      channel = null;
    }
    channelRef.current = channel;
    if (channel)
      channel.onmessage = (event) => {
        // Notifications contain no credentials or profile data. Identity always comes from the API.
        generation.current++;
        if (event.data === 'login') {
          // Verify new cookie session via GET /auth/me first instead of blindly rotating refresh tokens on every tab.
          void runSessionRestore();
        } else {
          refreshFlightRef.current = null;
          commitSession(null);
        }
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
  }, [commitSession, refreshSession, runSessionRestore]);

  const login = useCallback(
    async (input: LoginInput): Promise<AuthUser> => {
      // Deduplicate rapid double-Enter/double-click BEFORE acquiring the Web Lock queue.
      return withInFlightLock('auth:login', () =>
        withSessionLock(async () => {
          const raw = await apiClient.post<{ expires_at: number; user: RawV2User }>(
            '/auth/login',
            {
              email: input.identifier,
              password: input.password,
            },
            { skipAuth: true, lockKey: '' },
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
        }),
      );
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
      isSessionOffline,
      sessionUnavailableKind,
      isRetryingSession,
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
      retrySessionRestore,
      refreshUser,
    }),
    [
      session,
      user,
      isLoading,
      isSessionOffline,
      sessionUnavailableKind,
      isRetryingSession,
      hasRole,
      login,
      logout,
      refreshSession,
      retrySessionRestore,
      refreshUser,
    ],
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

export function OfflineSessionGate() {
  const { retrySessionRestore, isRetryingSession, sessionUnavailableKind } = useAuth();
  const isServerError = sessionUnavailableKind === 'server_error';
  return (
    <main className="min-h-[100dvh] bg-surface flex items-center justify-center p-6">
      <div
        role="alert"
        data-testid="auth-offline-gate"
        className="w-full max-w-md rounded-md border border-border bg-surface-card p-6 text-center shadow-sm flex flex-col items-center gap-3"
      >
        <span className="font-label text-label-sm uppercase tracking-wider text-accent">
          Yudha Nusantara HRIS
        </span>
        <div className="w-12 h-12 rounded-md bg-warning-bg border border-warning/30 text-on-warning-bg flex items-center justify-center">
          <WifiOff className="w-6 h-6" aria-hidden="true" />
        </div>
        <h1 className="font-title text-title-lg text-on-surface-card">
          {isServerError ? 'Layanan Server Sementara Terganggu' : 'Perangkat Sedang Offline'}
        </h1>
        <p className="font-body text-body-sm text-outline">
          {isServerError
            ? 'Server HRIS sedang sibuk atau belum merespons. Sesi dan halaman Anda tetap terjaga — silakan coba sambungkan ulang beberapa saat lagi.'
            : 'Sesi akun belum dapat diverifikasi karena tidak ada koneksi internet. Halaman Anda tetap terjaga dan akan tersambung otomatis begitu jaringan kembali aktif.'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button
            type="button"
            disabled={isRetryingSession}
            onClick={() => void retrySessionRestore()}
            className="inline-flex items-center gap-1.5 rounded px-4 py-2 bg-primary text-on-primary font-label text-label-md hover:opacity-95 disabled:opacity-60"
          >
            <RefreshCw
              className={`w-4 h-4 ${isRetryingSession ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{isRetryingSession ? 'Menyambungkan...' : 'Coba Sambungkan Ulang'}</span>
          </button>
          <Link
            to="/login"
            className="inline-flex items-center rounded px-4 py-2 border border-border bg-surface-card text-on-surface font-label text-label-md hover:bg-surface-muted"
          >
            Halaman Login
          </Link>
        </div>
      </div>
    </main>
  );
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading, isSessionOffline } = useAuth();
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

  if (!isAuthenticated && isSessionOffline) {
    return <OfflineSessionGate />;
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
