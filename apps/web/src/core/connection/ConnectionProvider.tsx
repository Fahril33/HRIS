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
import { APP_CONSTANTS } from '@hris/shared';
import { env } from '@/env';
import { setConnectionStatus, type ConnectionStatus } from './connectionState';

export interface ConnectionContextValue {
  status: ConnectionStatus;
  isOnline: boolean;
  isOffline: boolean;
  isDegraded: boolean;
  isChecking: boolean;
  lastCheckedAt: Date | null;
  latencyMs: number | null;
  lastError: string | null;
  retryNow: () => Promise<ConnectionStatus>;
}

const ConnectionContext = createContext<ConnectionContextValue | null>(null);

export function ConnectionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<ConnectionStatus>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online',
  );
  const [isChecking, setIsChecking] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<Date | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  const inFlightRef = useRef<Promise<ConnectionStatus> | null>(null);
  const activeCtrlRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  const updateStatus = useCallback((next: ConnectionStatus) => {
    setConnectionStatus(next);
    if (mountedRef.current) {
      setStatus(next);
    }
  }, []);

  const checkHealth = useCallback(async (): Promise<ConnectionStatus> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      updateStatus('offline');
      if (mountedRef.current) {
        setLatencyMs(null);
        setLastError('Perangkat tidak terhubung ke jaringan internet.');
        setLastCheckedAt(new Date());
      }
      return 'offline';
    }

    if (inFlightRef.current) {
      return inFlightRef.current;
    }

    let run!: Promise<ConnectionStatus>;
    run = (async (): Promise<ConnectionStatus> => {
      if (mountedRef.current) setIsChecking(true);
      const started = performance.now();
      const ctrl = new AbortController();
      activeCtrlRef.current = ctrl;
      let timedOut = false;
      const timeoutId = window.setTimeout(() => {
        timedOut = true;
        ctrl.abort();
      }, APP_CONSTANTS.HEALTHCHECK_TIMEOUT_MS);

      try {
        const base = env.NEXT_PUBLIC_API_BASE_URL.replace(/\/+$/, '');
        const response = await fetch(`${base}/healthz`, {
          method: 'GET',
          cache: 'no-store',
          signal: ctrl.signal,
        });

        const elapsed = Math.round(performance.now() - started);

        if (!response.ok) {
          updateStatus('degraded');
          if (mountedRef.current) {
            setLatencyMs(elapsed);
            setLastError(`Server merespons status HTTP ${response.status}`);
            setLastCheckedAt(new Date());
          }
          return 'degraded';
        }

        updateStatus('online');
        if (mountedRef.current) {
          setLatencyMs(elapsed);
          setLastError(null);
          setLastCheckedAt(new Date());
        }
        return 'online';
      } catch (err) {
        // Ignore abort triggered by unmount/remount cleanup (not an actual timeout).
        if (!timedOut && activeCtrlRef.current !== ctrl) {
          return status;
        }
        const isBrowserOffline = typeof navigator !== 'undefined' && !navigator.onLine;
        const nextStatus: ConnectionStatus = isBrowserOffline ? 'offline' : 'degraded';
        updateStatus(nextStatus);

        if (mountedRef.current) {
          setLatencyMs(null);
          setLastError(
            timedOut || (err instanceof DOMException && err.name === 'AbortError')
              ? 'Server tidak merespons dalam 5 detik.'
              : err instanceof Error
                ? err.message
                : 'Gagal menghubungi server.',
          );
          setLastCheckedAt(new Date());
        }
        return nextStatus;
      } finally {
        window.clearTimeout(timeoutId);
        if (activeCtrlRef.current === ctrl) activeCtrlRef.current = null;
        if (mountedRef.current) setIsChecking(false);
        if (inFlightRef.current === run) inFlightRef.current = null;
      }
    })();

    inFlightRef.current = run;
    return run;
  }, [updateStatus]);

  useEffect(() => {
    mountedRef.current = true;
    void checkHealth();

    const handleOnline = () => {
      void checkHealth();
    };

    const handleOffline = () => {
      updateStatus('offline');
      setLatencyMs(null);
      setLastError('Perangkat dalam mode offline.');
      setLastCheckedAt(new Date());
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkHealth();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const intervalId = window.setInterval(() => {
      // Pause periodic health polling while tab/PWA is backgrounded to save mobile battery & data.
      if (typeof document !== 'undefined' && document.hidden) return;
      void checkHealth();
    }, APP_CONSTANTS.HEALTHCHECK_INTERVAL_MS);

    return () => {
      mountedRef.current = false;
      activeCtrlRef.current?.abort();
      activeCtrlRef.current = null;
      inFlightRef.current = null;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, [checkHealth, updateStatus]);

  const value = useMemo<ConnectionContextValue>(
    () => ({
      status,
      isOnline: status === 'online',
      isOffline: status === 'offline',
      isDegraded: status === 'degraded',
      isChecking,
      lastCheckedAt,
      latencyMs,
      lastError,
      retryNow: checkHealth,
    }),
    [status, isChecking, lastCheckedAt, latencyMs, lastError, checkHealth],
  );

  return <ConnectionContext.Provider value={value}>{children}</ConnectionContext.Provider>;
}

export function useConnection(): ConnectionContextValue {
  const ctx = useContext(ConnectionContext);
  if (!ctx) {
    throw new Error('useConnection harus dipanggil di dalam ConnectionProvider');
  }
  return ctx;
}
