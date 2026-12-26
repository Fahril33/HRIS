import { useEffect, useState } from 'react';
import { ExternalLink, FileText, Loader2, AlertCircle } from 'lucide-react';
import type { StorageBucket } from '@hris/shared';
import { apiClient } from '@/core/connection/apiClient';
import { Button, Modal } from '@/components/ui';
import { toSafeExternalUrl } from '@/lib/safeUrl';
import { getErrorMessage, getFileNameFromPath } from './formatters';
import type { SignedUrlResponse } from './types';

export interface SignedFilePreviewModalProps {
  open: boolean;
  onClose: () => void;
  bucket: StorageBucket;
  path: string | null;
  title?: string;
}

function isImagePath(path: string): boolean {
  return /\.(png|jpe?g|webp|gif)$/i.test(path);
}

export function SignedFilePreviewModal({
  open,
  onClose,
  bucket,
  path,
  title = 'Pratinjau Berkas',
}: SignedFilePreviewModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signedData, setSignedData] = useState<SignedUrlResponse | null>(null);

  useEffect(() => {
    if (!open || !path) {
      setSignedData(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setSignedData(null);

    apiClient
      .post<SignedUrlResponse>('/storage/signed-url', { bucket, path })
      .then((res) => {
        if (!cancelled) {
          setSignedData(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(getErrorMessage(err, 'Gagal memuat URL berkas sementara.'));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, bucket, path]);

  const fileName = getFileNameFromPath(path);
  const imageFile = path ? isImagePath(path) : false;
  const safeSignedUrl = toSafeExternalUrl(signedData?.signed_url);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={fileName ? `Berkas: ${fileName}` : undefined}
      size="xl"
      footer={
        <>
          {safeSignedUrl && (
            <a
              href={safeSignedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-border bg-surface-card font-label text-label-md text-on-surface hover:bg-surface-muted"
            >
              <ExternalLink className="w-4 h-4 text-accent" aria-hidden="true" />
              <span>Buka di Tab Baru</span>
            </a>
          )}
          <Button variant="secondary" onClick={onClose}>
            Tutup
          </Button>
        </>
      }
    >
      {loading && (
        <div className="min-h-[320px] flex flex-col items-center justify-center gap-3 text-outline">
          <Loader2 className="w-7 h-7 animate-spin text-accent" aria-hidden="true" />
          <p className="font-body text-body-sm">Membuat tautan sementara terenkripsi...</p>
        </div>
      )}

      {!loading && error && (
        <div className="min-h-[220px] flex flex-col items-center justify-center gap-2 text-center p-6 bg-error-bg/50 border border-error/20 rounded-md">
          <AlertCircle className="w-6 h-6 text-error" aria-hidden="true" />
          <p className="font-label text-label-md text-on-error-bg">Gagal Memuat Berkas</p>
          <p className="font-body text-body-sm text-on-surface-muted max-w-md">{error}</p>
        </div>
      )}

      {!loading && !error && signedData && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded bg-surface-muted border border-border">
            <span className="inline-flex items-center gap-2 font-mono text-mono-sm text-on-surface-muted truncate">
              <FileText className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
              <span className="truncate">{path}</span>
            </span>
            <span className="font-label text-label-sm text-outline shrink-0">
              Kedaluwarsa dalam {signedData.expires_in} dtk
            </span>
          </div>

          {!safeSignedUrl ? (
            <div className="min-h-[160px] flex flex-col items-center justify-center gap-2 text-center p-6 bg-error-bg/50 border border-error/20 rounded-md">
              <AlertCircle className="w-6 h-6 text-error" aria-hidden="true" />
              <p className="font-label text-label-md text-on-error-bg">Tautan Berkas Tidak Valid</p>
              <p className="font-body text-body-sm text-on-surface-muted max-w-md">
                URL berkas tidak menggunakan protokol HTTP/HTTPS yang aman.
              </p>
            </div>
          ) : imageFile ? (
            <div className="bg-surface-muted border border-border rounded-md p-3 flex items-center justify-center max-h-[60vh] overflow-auto">
              <img
                src={safeSignedUrl}
                alt={fileName || 'Pratinjau lampiran'}
                className="max-w-full max-h-[56vh] object-contain rounded"
              />
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="sm:hidden rounded border border-border bg-surface-muted px-3 py-2 font-body text-body-sm text-on-surface-muted">
                Jika pratinjau PDF tidak tampil penuh di browser ponsel, gunakan tombol{' '}
                <strong className="font-label text-on-surface">Buka di Tab Baru</strong> di bawah.
              </p>
              <iframe
                src={safeSignedUrl}
                title={fileName || 'Pratinjau PDF'}
                className="w-full h-[60vh] rounded-md border border-border bg-surface-muted"
              />
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
