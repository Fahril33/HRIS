import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { cn } from '@/lib/cn';
import { useConnection } from '@/core/connection/ConnectionProvider';
import {
  REALTIME_QUERY_GROUPS,
  reloadQueryGroup,
  type RealtimeQueryGroup,
} from '@/core/query/realtimeSync';
import { useToast } from './ToastProvider';

export interface RefreshButtonProps {
  /** Domain group whose data and related views should be reloaded. */
  group: RealtimeQueryGroup;
  label?: string;
  /** Compact icon-only presentation for dense headers/toolbars. */
  iconOnly?: boolean;
  /** Show a brief confirmation toast once reload completes. */
  showToast?: boolean;
  className?: string;
  'data-testid'?: string;
}

/**
 * Reusable reload button that invalidates and refetches a module's data along
 * with all related caches (and broadcasts the invalidation to sibling tabs).
 */
export function RefreshButton({
  group,
  label = 'Muat ulang',
  iconOnly = false,
  showToast = false,
  className,
  'data-testid': testId,
}: RefreshButtonProps) {
  const queryClient = useQueryClient();
  const { isOffline } = useConnection();
  const toast = useToast();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const refreshingRef = useRef(false);
  const mountedRef = useRef(true);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const handleRefresh = async () => {
    if (refreshingRef.current || isRefreshing) return;
    if (isOffline) {
      toast.error('Perangkat Offline', 'Data tidak dapat dimuat ulang saat tidak ada koneksi internet.');
      return;
    }
    refreshingRef.current = true;
    setIsRefreshing(true);
    try {
      await reloadQueryGroup(queryClient, group, true);
      if (showToast && mountedRef.current) {
        const keys = REALTIME_QUERY_GROUPS[group];
        const hasError = keys.some((queryKey) =>
          queryClient
            .getQueryCache()
            .findAll({ queryKey: [...queryKey], type: 'active' })
            .some((q) => q.state.status === 'error'),
        );
        if (hasError) {
          toast.warning('Sebagian data gagal dimuat', 'Periksa koneksi internet Anda lalu coba ulangi.');
        } else {
          toast.info('Data diperbarui', 'Data terbaru dan relasi terkait telah dimuat ulang.');
        }
      }
    } finally {
      timerRef.current = window.setTimeout(() => {
        refreshingRef.current = false;
        timerRef.current = null;
        if (mountedRef.current) {
          setIsRefreshing(false);
        }
      }, 300);
    }
  };

  return (
    <button
      type="button"
      data-testid={testId}
      onClick={() => void handleRefresh()}
      disabled={isRefreshing || isOffline}
      title={isOffline ? 'Tidak tersedia saat offline' : `${label} (beserta data terkait)`}
      aria-label={label}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded border border-border bg-surface-card text-on-surface font-label text-label-sm hover:bg-surface-muted transition-colors duration-state-change disabled:opacity-60 shrink-0',
        iconOnly ? 'p-2' : 'px-3 py-1.5',
        className,
      )}
    >
      <RefreshCw
        className={cn('w-4 h-4 text-outline shrink-0', isRefreshing && 'animate-spin text-accent')}
        aria-hidden="true"
      />
      {!iconOnly && <span>{label}</span>}
    </button>
  );
}
