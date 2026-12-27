import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/core/connection/apiClient';
import { useConnection } from '@/core/connection/ConnectionProvider';
import { useAuth } from '@/core/auth/AuthContext';
import { REALTIME_QUERY_GROUPS, type RealtimeQueryGroup } from './realtimeSync';

export interface SyncVersionDomains {
  attendance: number;
  daily_reports: number;
  leave_requests: number;
  employees: number;
  satkers: number;
  leaderboard: number;
  dashboard: number;
}

export interface SyncVersionsResponse {
  domains: SyncVersionDomains;
  server_time: string;
}

export type SyncDomainKey = keyof SyncVersionDomains;

const SYNC_DOMAIN_TO_GROUP: Record<SyncDomainKey, RealtimeQueryGroup> = {
  attendance: 'attendance',
  daily_reports: 'reports',
  leave_requests: 'ess',
  employees: 'employees',
  satkers: 'satkers',
  leaderboard: 'leaderboard',
  dashboard: 'dashboard',
};

/**
 * Pure comparison helper: returns only the domain keys whose monotonic counter
 * strictly increased since the previous snapshot. Fail-open zeros (0 -> 0) are ignored.
 */
export function diffSyncVersionDomains(
  previous: SyncVersionDomains | null,
  current: SyncVersionDomains,
): SyncDomainKey[] {
  if (!previous) return [];
  const changed: SyncDomainKey[] = [];
  for (const key of Object.keys(SYNC_DOMAIN_TO_GROUP) as SyncDomainKey[]) {
    const prevVal = previous[key];
    const nextVal = current[key];
    if (typeof nextVal === 'number' && typeof prevVal === 'number' && nextVal > prevVal) {
      changed.push(key);
    }
  }
  return changed;
}

const POLL_INTERVAL_MS = 25_000;

/**
 * Polls `GET /api/v1/sync/versions` lightly while authenticated, online, and visible.
 * Only invalidates React Query caches for domains whose Redis version counter actually changed.
 */
export function useSyncVersionsPolling(): void {
  const { isAuthenticated } = useAuth();
  const { isOffline } = useConnection();
  const queryClient = useQueryClient();
  const prevDomainsRef = useRef<SyncVersionDomains | null>(null);
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (!isAuthenticated) {
      prevDomainsRef.current = null;
      return;
    }
    if (isOffline) return;

    let cancelled = false;

    const pollOnce = async () => {
      if (cancelled || inFlightRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      inFlightRef.current = true;
      try {
        const res = await apiClient.get<SyncVersionsResponse>('/sync/versions');
        if (cancelled || !res?.domains) return;
        const changed = diffSyncVersionDomains(prevDomainsRef.current, res.domains);
        prevDomainsRef.current = res.domains;

        if (changed.length > 0) {
          const seenKeys = new Set<string>();
          for (const domain of changed) {
            const group = SYNC_DOMAIN_TO_GROUP[domain];
            for (const qk of REALTIME_QUERY_GROUPS[group]) {
              const sig = qk.join('|');
              if (seenKeys.has(sig)) continue;
              seenKeys.add(sig);
              void queryClient.invalidateQueries({ queryKey: [...qk] });
            }
          }
        }
      } catch {
        // Fail-open: never disturb the user on transient sync poll errors.
      } finally {
        inFlightRef.current = false;
      }
    };

    void pollOnce();
    const timer = window.setInterval(() => {
      void pollOnce();
    }, POLL_INTERVAL_MS);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void pollOnce();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isAuthenticated, isOffline, queryClient]);
}
