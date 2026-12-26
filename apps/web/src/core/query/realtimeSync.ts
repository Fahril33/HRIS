import type { QueryClient } from '@tanstack/react-query';

const SYNC_CHANNEL_NAME = 'hris-query-sync';
const TAB_ID = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Defines which React Query root keys are related to each domain.
 * Reloading or invalidating a domain refreshes both its own data and its
 * dependent views (e.g. dashboard KPIs, sidebar badges, schedules, leaderboard).
 */
export const REALTIME_QUERY_GROUPS = {
  dashboard: [
    ['dashboard-summary'],
    ['dashboard-kpi'],
    ['dashboard-daily-reports'],
    ['dashboard-late'],
    ['attendances'],
    ['leave-requests'],
  ],
  satkers: [['satkers'], ['regions'], ['positions'], ['holidays'], ['dashboard-kpi'], ['dashboard-summary']],
  employees: [
    ['employees'],
    ['employee-schedules'],
    ['employee-shifts'],
    ['shifts'],
    ['satkers'],
    ['positions'],
    ['dashboard-kpi'],
    ['dashboard-summary'],
  ],
  attendance: [
    ['attendances'],
    ['employees'],
    ['shifts'],
    ['holidays'],
    ['dashboard-kpi'],
    ['dashboard-summary'],
    ['leaderboard'],
  ],
  reports: [['daily-reports'], ['dashboard-daily-reports'], ['leaderboard'], ['dashboard-kpi']],
  leaderboard: [['leaderboard'], ['attendances'], ['daily-reports']],
  ess: [
    ['leave-requests'],
    ['leave-types'],
    ['attendances'],
    ['dashboard-kpi'],
    ['dashboard-summary'],
  ],
  compensation: [['compensations'], ['employees'], ['payslips']],
  payslips: [['payslips'], ['compensations'], ['employees']],
  audit: [['audit-logs']],
  mobileAttendance: [['attendances'], ['auth', 'me'], ['leave-requests']],
} as const;

export type RealtimeQueryGroup = keyof typeof REALTIME_QUERY_GROUPS;

interface SyncMessage {
  type: 'invalidate';
  senderId: string;
  keys: ReadonlyArray<readonly string[]>;
  sentAt: number;
}

let sharedChannel: BroadcastChannel | null = null;

function getSyncChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return sharedChannel;
}

export function routeToQueryGroup(pathname: string): RealtimeQueryGroup | null {
  if (pathname.startsWith('/admin/dashboard')) return 'dashboard';
  if (pathname.startsWith('/admin/wilayah')) return 'satkers';
  if (pathname.startsWith('/admin/karyawan')) return 'employees';
  if (pathname.startsWith('/admin/rekap')) return 'attendance';
  if (pathname.startsWith('/admin/laporan')) return 'reports';
  if (pathname.startsWith('/admin/leaderboard')) return 'leaderboard';
  if (pathname.startsWith('/admin/ess')) return 'ess';
  if (pathname.startsWith('/admin/potongan')) return 'compensation';
  if (pathname.startsWith('/admin/kasbon-slip')) return 'payslips';
  if (pathname.startsWith('/admin/audit')) return 'audit';
  if (pathname.startsWith('/m/absen') || pathname.startsWith('/m/riwayat')) return 'mobileAttendance';
  if (pathname.startsWith('/m/ess')) return 'ess';
  if (pathname.startsWith('/m/laporan')) return 'reports';
  if (pathname.startsWith('/m/slip')) return 'payslips';
  return null;
}

/**
 * Invalidates the specified query keys in the local QueryClient AND notifies
 * sibling tabs of the same browser origin via BroadcastChannel.
 */
export async function invalidateQueryKeysWithSync(
  queryClient: QueryClient,
  keys: ReadonlyArray<readonly string[]>,
  broadcast = true,
): Promise<void> {
  await Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey: [...queryKey] })));
  if (broadcast) {
    const channel = getSyncChannel();
    if (channel) {
      const msg: SyncMessage = {
        type: 'invalidate',
        senderId: TAB_ID,
        keys,
        sentAt: Date.now(),
      };
      try {
        channel.postMessage(msg);
      } catch {
        // Ignore closed/unavailable channel errors.
      }
    }
  }
}

/**
 * Reloads a domain group and all its related caches across the active tab
 * and sibling browser tabs.
 */
export async function reloadQueryGroup(
  queryClient: QueryClient,
  group: RealtimeQueryGroup,
  broadcast = true,
): Promise<void> {
  const keys = REALTIME_QUERY_GROUPS[group];
  await invalidateQueryKeysWithSync(queryClient, keys, broadcast);
}

/**
 * Subscribes a QueryClient to cross-tab invalidation events from sibling tabs.
 * Returns a cleanup function for React `useEffect`.
 */
export function subscribeCrossTabQuerySync(queryClient: QueryClient): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => undefined;
  let channel: BroadcastChannel;
  try {
    channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
  } catch {
    return () => undefined;
  }

  const handleMessage = (event: MessageEvent<SyncMessage>) => {
    const data = event.data;
    if (!data || data.type !== 'invalidate' || data.senderId === TAB_ID || !Array.isArray(data.keys)) return;
    for (const key of data.keys) {
      if (Array.isArray(key) && key.length > 0) {
        void queryClient.invalidateQueries({ queryKey: [...key] });
      }
    }
  };

  channel.addEventListener('message', handleMessage);
  return () => {
    channel.removeEventListener('message', handleMessage);
    channel.close();
  };
}
