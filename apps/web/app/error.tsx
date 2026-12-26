'use client';

import { useEffect } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';

export default function GlobalAppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const isOffline =
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    /ChunkLoadError|Loading chunk|Failed to fetch|NetworkError/i.test(error?.message ?? '');

  useEffect(() => {
    if (!isOffline) return;
    const onOnline = () => reset();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [isOffline, reset]);

  return (
    <main className="min-h-screen bg-surface flex items-center justify-center p-6">
      <div
        role="alert"
        className="w-full max-w-md rounded-md border border-border bg-surface-card p-6 text-center shadow-sm flex flex-col items-center gap-3"
      >
        <div className="w-12 h-12 rounded-md bg-warning-bg border border-warning/30 text-on-warning-bg flex items-center justify-center">
          <WifiOff className="w-6 h-6" aria-hidden="true" />
        </div>
        <h1 className="font-title text-title-lg text-on-surface-card">
          {isOffline ? 'Aplikasi Tidak Dapat Dimuat Saat Offline' : 'Gagal Memuat Aplikasi HRIS'}
        </h1>
        <p className="font-body text-body-sm text-outline">
          {isOffline
            ? 'Pastikan koneksi internet perangkat aktif agar modul aplikasi dapat dimuat.'
            : 'Terjadi kendala saat menyiapkan antarmuka aplikasi. Silakan coba muat ulang.'}
        </p>
        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-1.5 rounded px-4 py-2 bg-primary text-on-primary font-label text-label-md hover:opacity-95"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Coba Lagi</span>
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-1.5 rounded px-4 py-2 border border-border bg-surface-card text-on-surface font-label text-label-md hover:bg-surface-muted"
          >
            Muat Ulang
          </button>
        </div>
      </div>
    </main>
  );
}
