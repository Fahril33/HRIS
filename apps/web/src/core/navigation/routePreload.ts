import type { QueryClient } from '@tanstack/react-query';
import { apiClient } from '@/core/connection/apiClient';
import { getConnectionStatus } from '@/core/connection/connectionState';

type RouteImporter = () => Promise<unknown>;

export const routeImporters = {
  '/login': () => import('@/views/LoginPage'),
  '/register': () => import('@/views/RegisterPage'),

  '/m/absen': () => import('@/views/mobile/AttendanceHomePage'),
  '/m/riwayat': () => import('@/views/mobile/AttendanceHistoryPage'),
  '/m/laporan': () => import('@/views/mobile/DailyReportsPage'),
  '/m/leaderboard': () => import('@/features/leaderboard/LeaderboardView'),
  '/m/ess': () => import('@/views/mobile/EssRequestPage'),
  '/m/slip': () => import('@/views/mobile/PayslipLoansPage'),
  '/m/profil': () => import('@/views/mobile/ProfilePage'),

  '/admin/dashboard': () => import('@/views/admin/DashboardPage'),
  '/admin/wilayah': () => import('@/views/admin/RegionsGeofencingPage'),
  '/admin/karyawan': () => import('@/views/admin/EmployeesShiftsPage'),
  '/admin/rekap': () => import('@/views/admin/AttendanceRecapPage'),
  '/admin/laporan': () => import('@/views/admin/DailyReportsAdminPage'),
  '/admin/leaderboard': () => import('@/features/leaderboard/LeaderboardView'),
  '/admin/ess': () => import('@/views/admin/EssApprovalsPage'),
  '/admin/potongan': () => import('@/views/admin/MonthlyDeductionsPage'),
  '/admin/kasbon-slip': () => import('@/views/admin/LoansPayslipsPage'),
  '/admin/audit': () => import('@/views/admin/AuditLogsPage'),
} as const satisfies Record<string, RouteImporter>;

export type PreloadableRoutePath = keyof typeof routeImporters;

export const ADMIN_WARMUP_ROUTES: readonly PreloadableRoutePath[] = [
  '/admin/dashboard',
  '/admin/karyawan',
  '/admin/rekap',
  '/admin/laporan',
  '/admin/leaderboard',
  '/admin/ess',
  '/admin/wilayah',
  '/admin/potongan',
  '/admin/kasbon-slip',
  '/admin/audit',
];

export const MOBILE_WARMUP_ROUTES: readonly PreloadableRoutePath[] = [
  '/m/absen',
  '/m/riwayat',
  '/m/laporan',
  '/m/leaderboard',
  '/m/ess',
  '/m/slip',
  '/m/profil',
];

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

function getNetworkInfo(): NetworkInformationLike | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
}

function isConstrainedNetwork(): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (getConnectionStatus() !== 'online') return true;
  const conn = getNetworkInfo();
  if (!conn) return false;
  return Boolean(conn.saveData || conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g');
}

const preloadedChunks = new Set<string>();

function normalizeRoutePath(rawPath: string): string {
  const [pathname] = rawPath.split('?');
  return pathname || rawPath;
}

/**
 * Speculatively downloads a lazy-loaded route JS chunk so switching menus is instant.
 * Safe to call repeatedly; failed attempts are evicted so later hover/click retries cleanly.
 */
export function prefetchRouteChunk(rawPath: string): Promise<void> {
  if (isConstrainedNetwork()) return Promise.resolve();
  const path = normalizeRoutePath(rawPath);
  if (preloadedChunks.has(path)) return Promise.resolve();
  const importer = (routeImporters as Record<string, RouteImporter | undefined>)[path];
  if (!importer) return Promise.resolve();

  preloadedChunks.add(path);
  return importer()
    .then(() => undefined)
    .catch(() => {
      preloadedChunks.delete(path);
    });
}

/**
 * Staggers background chunk preloading sequentially during browser idle time so menu switching
 * has zero JS download latency without flooding constrained/degraded links.
 */
export function warmUpRoutesOnIdle(
  paths: readonly PreloadableRoutePath[],
  currentPath?: string,
): () => void {
  if (typeof window === 'undefined' || isConstrainedNetwork()) {
    return () => {};
  }

  const active = currentPath ? normalizeRoutePath(currentPath) : null;
  const queue = paths.filter((p) => p !== active && !preloadedChunks.has(p));
  if (queue.length === 0) return () => {};

  let cancelled = false;
  let timerId: number | null = null;
  let idleId: number | null = null;

  const scheduleNext = (index: number) => {
    if (cancelled || index >= queue.length) return;
    const run = () => {
      if (cancelled || isConstrainedNetwork()) return;
      void prefetchRouteChunk(queue[index]!).finally(() => {
        if (cancelled) return;
        timerId = window.setTimeout(() => scheduleNext(index + 1), 250);
      });
    };

    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(run, { timeout: 2000 });
    } else {
      timerId = window.setTimeout(run, 300);
    }
  };

  // Let the current route settle its initial paint & data requests first.
  timerId = window.setTimeout(() => scheduleNext(0), 1200);

  return () => {
    cancelled = true;
    if (timerId !== null) window.clearTimeout(timerId);
    if (idleId !== null && typeof window.cancelIdleCallback === 'function') {
      window.cancelIdleCallback(idleId);
    }
  };
}

/**
 * Intent-based lightweight data prefetch on link hover/focus/touch.
 * Respects React Query staleTime so repeated hovers never spam the backend.
 */
export function prefetchRouteData(
  queryClient: QueryClient,
  rawPath: string,
  regionId?: string | null,
): void {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (isConstrainedNetwork()) return;

  const path = normalizeRoutePath(rawPath);
  const staleTime = 60_000;

  switch (path) {
    case '/admin/wilayah':
      void queryClient.prefetchQuery({
        queryKey: ['satkers'],
        queryFn: () => apiClient.get('/satkers', { query: { limit: 100 } }),
        staleTime,
      });
      break;
    case '/admin/karyawan':
      void queryClient.prefetchQuery({
        queryKey: ['employees', 'active-count', regionId ?? null],
        queryFn: () =>
          apiClient.getPaginated('/employees', {
            query: {
              satker_id: regionId ?? undefined,
              account_status: 'ACTIVE',
              role: 'EMPLOYEE',
              limit: 100,
            },
          }),
        staleTime,
      });
      break;
    case '/m/profil':
      void queryClient.prefetchQuery({
        queryKey: ['auth', 'me'],
        queryFn: () => apiClient.get('/auth/me'),
        staleTime,
      });
      break;
    case '/m/ess':
      void queryClient.prefetchQuery({
        queryKey: ['leave-types', 'active'],
        queryFn: () => apiClient.get('/leave-types', { query: { is_active: true } }),
        staleTime,
      });
      break;
    default:
      break;
  }
}
