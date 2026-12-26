import { Component, createContext, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw, WifiOff } from 'lucide-react';
import { Button } from './Button';

export const RetryNonceContext = createContext<number>(0);

export interface RouteErrorBoundaryProps {
  children: ReactNode;
  /** Change this value (e.g. `location.pathname`) to automatically clear errors on navigation. */
  resetKey?: string;
  /** `'route'` renders inside the active shell; `'app'` fills the viewport. */
  scope?: 'route' | 'app';
}

interface RouteErrorBoundaryState {
  error: Error | null;
  retryNonce: number;
}

export function isChunkLoadError(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : '';
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|NetworkError|Failed to fetch/i.test(
    msg,
  );
}

export function isOfflineOrChunkError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  return isChunkLoadError(error);
}

export class RouteErrorBoundary extends Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  override state: RouteErrorBoundaryState = { error: null, retryNonce: 0 };
  private onlineListenerAttached = false;

  static getDerivedStateFromError(error: unknown): Partial<RouteErrorBoundaryState> {
    return {
      error: error instanceof Error ? error : new Error(String(error ?? 'Terjadi kesalahan')),
    };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo) {
    this.syncOnlineListener();
  }

  override componentDidUpdate(prevProps: RouteErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState((prev) => ({ error: null, retryNonce: prev.retryNonce + 1 }));
    }
    this.syncOnlineListener();
  }

  override componentWillUnmount() {
    this.detachOnlineListener();
  }

  private handleOnline = () => {
    if (this.state.error && isOfflineOrChunkError(this.state.error)) {
      this.setState((prev) => ({ error: null, retryNonce: prev.retryNonce + 1 }));
    }
  };

  private syncOnlineListener() {
    const shouldListen = Boolean(this.state.error && isOfflineOrChunkError(this.state.error));
    if (shouldListen && !this.onlineListenerAttached && typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
      this.onlineListenerAttached = true;
    } else if (!shouldListen && this.onlineListenerAttached) {
      this.detachOnlineListener();
    }
  }

  private detachOnlineListener() {
    if (this.onlineListenerAttached && typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
      this.onlineListenerAttached = false;
    }
  }

  private handleRetry = () => {
    this.setState((prev) => ({ error: null, retryNonce: prev.retryNonce + 1 }));
  };

  private handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  override render() {
    const { error, retryNonce } = this.state;
    const { scope = 'route', children } = this.props;

    if (!error) {
      return (
        <RetryNonceContext.Provider value={retryNonce}>
          {children}
        </RetryNonceContext.Provider>
      );
    }

    const browserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const chunkFailure = isChunkLoadError(error);
    const isActuallyOffline = browserOffline;
    const wrapperClass =
      scope === 'app'
        ? 'min-h-screen bg-surface flex items-center justify-center p-6'
        : 'min-h-[280px] flex items-center justify-center p-6';

    const title = isActuallyOffline
      ? 'Halaman Belum Tersedia Saat Offline'
      : chunkFailure
        ? 'Modul Halaman Perlu Dimuat Ulang'
        : 'Terjadi Gangguan Saat Memuat Halaman';

    const description = isActuallyOffline
      ? 'Modul halaman ini belum tersimpan di perangkat Anda. Hubungkan kembali internet untuk memuatnya, atau pilih menu lain yang sudah terbuka.'
      : chunkFailure
        ? 'Versi aplikasi baru saja diperbarui atau berkas modul gagal dimuat. Klik Muat Ulang Aplikasi untuk mengambil versi terbaru.'
        : 'Halaman mengalami kendala tak terduga. Coba muat ulang halaman atau kembali ke menu lain.';

    return (
      <div className={wrapperClass} role="alert">
        <div className="w-full max-w-md rounded-md border border-border bg-surface-card p-6 text-center shadow-sm flex flex-col items-center gap-3">
          <div
            className={`w-12 h-12 rounded-md border flex items-center justify-center ${
              isActuallyOffline || chunkFailure
                ? 'bg-warning-bg border-warning/30 text-on-warning-bg'
                : 'bg-error-bg border-error/30 text-on-error-bg'
            }`}
          >
            {isActuallyOffline ? (
              <WifiOff className="w-6 h-6" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-6 h-6" aria-hidden="true" />
            )}
          </div>
          <h2 className="font-title text-title-md text-on-surface-card">{title}</h2>
          <p className="font-body text-body-sm text-outline">{description}</p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {!isActuallyOffline && chunkFailure ? (
              <>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                  onClick={this.handleReload}
                >
                  Muat Ulang Aplikasi
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                  onClick={this.handleRetry}
                >
                  Coba Lagi
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                  onClick={this.handleRetry}
                >
                  Coba Muat Ulang
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                  onClick={this.handleReload}
                >
                  Muat Ulang Aplikasi
                </Button>
              </>
            )}
          </div>
          {isActuallyOffline && (
            <p className="font-body text-xs text-outline">
              Akan dicoba ulang otomatis begitu koneksi internet tersambung.
            </p>
          )}
        </div>
      </div>
    );
  }
}
