import { ExternalLink, FileText, AlertCircle } from 'lucide-react';
import type { StorageBucket } from '@hris/shared';
import { Button, Modal } from '@/components/ui';
import { toSafeExternalUrl } from '@/lib/safeUrl';
import { getFileNameFromPath } from './formatters';

export interface SignedFilePreviewModalProps {
  open: boolean;
  onClose: () => void;
  bucket?: StorageBucket;
  path: string | null;
  title?: string;
}

function isImagePath(path: string): boolean {
  const clean = path.split('?')[0] ?? path;
  return /\.(png|jpe?g|webp|gif)$/i.test(clean);
}

/**
 * Displays a presigned file URL returned directly in backend DTOs (`*_url`).
 * Backend Wave 4 does not expose `POST /storage/signed-url`.
 */
export function SignedFilePreviewModal({
  open,
  onClose,
  path,
  title = 'Pratinjau Berkas',
}: SignedFilePreviewModalProps) {
  const fileName = getFileNameFromPath(path);
  const imageFile = path ? isImagePath(path) : false;
  const safeSignedUrl = toSafeExternalUrl(path);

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
      <div className="flex flex-col gap-3">
        {!safeSignedUrl ? (
          <div className="min-h-[160px] flex flex-col items-center justify-center gap-2 text-center p-6 bg-error-bg/50 border border-error/20 rounded-md">
            <AlertCircle className="w-6 h-6 text-error" aria-hidden="true" />
            <p className="font-label text-label-md text-on-error-bg">Tautan Berkas Tidak Valid</p>
            <p className="font-body text-body-sm text-on-surface-muted max-w-md">
              URL berkas tidak tersedia atau tidak menggunakan protokol HTTP/HTTPS yang aman.
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded bg-surface-muted border border-border">
              <span className="inline-flex items-center gap-2 font-mono text-mono-sm text-on-surface-muted truncate">
                <FileText className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                <span className="truncate">{fileName || path}</span>
              </span>
            </div>

            {imageFile ? (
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
          </>
        )}
      </div>
    </Modal>
  );
}
