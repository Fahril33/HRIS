import { AlertTriangle, RefreshCw, WifiOff } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useConnection } from './ConnectionProvider';

export function ConnectionBanner({ className }: { className?: string }) {
  const { status, isChecking, retryNow } = useConnection();

  if (status === 'online') {
    return null;
  }

  const isOffline = status === 'offline';

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'w-full border-b px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-body-sm transition-colors duration-state-change',
        isOffline
          ? 'bg-error-bg text-on-error-bg border-error/30'
          : 'bg-warning-bg text-on-warning-bg border-warning/30',
        className,
      )}
    >
      <div className="flex items-center gap-2 min-w-0">
        {isOffline ? (
          <WifiOff className="w-4 h-4 shrink-0 text-error" aria-hidden="true" />
        ) : (
          <AlertTriangle className="w-4 h-4 shrink-0 text-warning" aria-hidden="true" />
        )}
        <p className="font-label text-label-md truncate sm:whitespace-normal">
          {isOffline
            ? 'Anda sedang offline. Absensi dan pengiriman data dinonaktifkan hingga koneksi kembali.'
            : 'Koneksi ke server terganggu. Data mungkin tidak sinkron secara realtime.'}
        </p>
      </div>

      <button
        type="button"
        onClick={() => void retryNow()}
        disabled={isChecking}
        className={cn(
          'inline-flex items-center gap-1.5 px-3 py-1 rounded font-label text-label-sm border shrink-0 transition-colors duration-state-change disabled:opacity-60',
          isOffline
            ? 'bg-surface-card text-on-error-bg border-error/30 hover:bg-error/10'
            : 'bg-surface-card text-on-warning-bg border-warning/30 hover:bg-warning/10',
        )}
      >
        <RefreshCw className={cn('w-3.5 h-3.5', isChecking && 'animate-spin')} aria-hidden="true" />
        <span>{isChecking ? 'Memeriksa...' : 'Coba Lagi'}</span>
      </button>
    </div>
  );
}

export function ConnectionStatusPill({
  variant = 'light',
  className,
}: {
  variant?: 'light' | 'dark';
  className?: string;
}) {
  const { status, isChecking, retryNow } = useConnection();

  const label = status === 'online' ? 'Online' : status === 'degraded' ? 'Terbatas' : 'Offline';

  const dotColor =
    status === 'online' ? 'bg-success' : status === 'degraded' ? 'bg-warning' : 'bg-error';

  const pillClasses =
    variant === 'dark'
      ? status === 'online'
        ? 'bg-primary-soft text-on-primary border-on-primary/20'
        : status === 'degraded'
          ? 'bg-warning-bg/15 text-warning border-warning/40'
          : 'bg-error-bg/15 text-error border-error/40'
      : status === 'online'
        ? 'bg-success-bg text-on-success-bg border-success/20'
        : status === 'degraded'
          ? 'bg-warning-bg text-on-warning-bg border-warning/30'
          : 'bg-error-bg text-on-error-bg border-error/30';

  return (
    <button
      type="button"
      onClick={() => void retryNow()}
      title="Klik untuk memeriksa ulang koneksi server"
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-label text-label-sm transition-colors duration-state-change',
        pillClasses,
        className,
      )}
    >
      <span
        className={cn('w-2 h-2 rounded-full shrink-0', dotColor, isChecking && 'animate-pulse')}
        aria-hidden="true"
      />
      <span>{label}</span>
    </button>
  );
}
