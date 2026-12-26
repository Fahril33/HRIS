import { AlertCircle, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Button } from './Button';

export interface QueryErrorStateProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
  isRetrying?: boolean;
  variant?: 'block' | 'banner';
  className?: string;
}

export function QueryErrorState({
  title = 'Gagal memuat data',
  message = 'Terjadi gangguan koneksi atau layanan server saat mengambil data. Silakan coba muat ulang.',
  onRetry,
  isRetrying = false,
  variant = 'block',
  className,
}: QueryErrorStateProps) {
  if (variant === 'banner') {
    return (
      <div
        role="alert"
        className={cn(
          'rounded border border-error/30 bg-error-bg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-body-sm text-on-error-bg',
          className,
        )}
      >
        <div className="flex items-start gap-2 min-w-0">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0">
            <span className="font-label text-label-md">{title}</span>
            {message ? <span className="ml-1.5 font-body">{message}</span> : null}
          </div>
        </div>
        {onRetry && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={isRetrying}
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
            onClick={onRetry}
          >
            Muat Ulang
          </Button>
        )}
      </div>
    );
  }

  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center text-center py-10 px-6 gap-2.5',
        className,
      )}
    >
      <div className="w-11 h-11 rounded-md bg-error-bg border border-error/30 flex items-center justify-center text-on-error-bg">
        <AlertCircle className="w-5 h-5" aria-hidden="true" />
      </div>
      <h3 className="font-title text-title-md text-on-surface">{title}</h3>
      <p className="font-body text-body-sm text-outline max-w-md">{message}</p>
      {onRetry && (
        <div className="mt-1">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={isRetrying}
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
            onClick={onRetry}
          >
            Coba Muat Ulang
          </Button>
        </div>
      )}
    </div>
  );
}
