import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Camera, Trash2, Upload } from 'lucide-react';
import { Button, Modal, UserAvatar, useToast } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useConnection } from '@/core/connection/ConnectionProvider';
import { getErrorMessage } from '@/features/admin-hr/formatters';
import { compressImageFile, formatFileSize } from '@/features/mobile/imageCompression';

export interface AvatarUploadModalProps {
  open: boolean;
  onClose: () => void;
  currentAvatarUrl?: string | null;
  displayName: string;
}

const AVATAR_MAX_DIMENSION = 720;
const AVATAR_MAX_BYTES = 512 * 1024; // 512 KB compressed JPEG

export function AvatarUploadModal({
  open,
  onClose,
  currentAvatarUrl,
  displayName,
}: AvatarUploadModalProps) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { refreshUser } = useAuth();
  const { isOffline } = useConnection();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileNote, setFileNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const isBusy = isProcessing || isUploading || isDeleting;

  const revokePreview = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  };

  useEffect(() => {
    if (!open) {
      revokePreview();
      setSelectedFile(null);
      setPreviewUrl(null);
      setFileNote(null);
      setErrorMsg(null);
      setIsProcessing(false);
    }
    return () => {
      if (!open) revokePreview();
    };
  }, [open]);

  useEffect(() => {
    return () => revokePreview();
  }, []);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    // Reset input value immediately so Safari allows re-selecting the exact same file.
    e.target.value = '';
    if (!rawFile) return;

    setErrorMsg(null);
    setIsProcessing(true);
    try {
      const compressed = await compressImageFile(rawFile, {
        maxDimension: AVATAR_MAX_DIMENSION,
        maxBytes: AVATAR_MAX_BYTES,
        outputMimeType: 'image/jpeg',
      });
      revokePreview();
      const nextPreview = URL.createObjectURL(compressed.file);
      previewUrlRef.current = nextPreview;
      setSelectedFile(compressed.file);
      setPreviewUrl(nextPreview);
      setFileNote(
        compressed.wasCompressed
          ? `Dikompresi ${formatFileSize(compressed.originalSize)} → ${formatFileSize(compressed.compressedSize)}`
          : `Ukuran berkas: ${formatFileSize(compressed.compressedSize)}`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses gambar yang dipilih.');
    } finally {
      setIsProcessing(false);
    }
  };

  const syncAvatarCaches = () => {
    void queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
    void queryClient.invalidateQueries({ queryKey: ['employees'] });
    void queryClient.invalidateQueries({ queryKey: ['leaderboard'] });
    void refreshUser().catch(() => undefined);
  };

  const handleUpload = async () => {
    if (!selectedFile || isBusy) return;
    if (isOffline) {
      setErrorMsg('Tidak dapat mengunggah foto saat perangkat offline.');
      return;
    }

    setErrorMsg(null);
    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append('avatar', selectedFile, selectedFile.name);
      await apiClient.post('/auth/me/avatar', formData, {
        lockKey: 'auth:avatar-upload',
        criticalOperation: 'mutation',
      });
      toast.success('Foto profil diperbarui', 'Foto profil baru Anda berhasil disimpan.');
      syncAvatarCaches();
      onClose();
    } catch (err) {
      const msg =
        err instanceof ApiClientError && (err.status === 404 || err.status === 405)
          ? 'Fitur unggah foto profil sedang disiapkan di server (Wave 6B).'
          : getErrorMessage(err, 'Gagal mengunggah foto profil.');
      setErrorMsg(msg);
      toast.error('Unggah foto gagal', msg);
    } finally {
      setIsUploading(false);
    }
  };

  const handleDelete = async () => {
    if (!currentAvatarUrl || isBusy) return;
    if (isOffline) {
      setErrorMsg('Tidak dapat menghapus foto saat perangkat offline.');
      return;
    }

    setErrorMsg(null);
    setIsDeleting(true);
    try {
      await apiClient.del('/auth/me/avatar', {
        lockKey: 'auth:avatar-delete',
        criticalOperation: 'mutation',
      });
      toast.success('Foto profil dihapus', 'Profil kembali menampilkan inisial nama Anda.');
      syncAvatarCaches();
      onClose();
    } catch (err) {
      const msg =
        err instanceof ApiClientError && (err.status === 404 || err.status === 405)
          ? 'Fitur hapus foto profil sedang disiapkan di server (Wave 6B).'
          : getErrorMessage(err, 'Gagal menghapus foto profil.');
      setErrorMsg(msg);
      toast.error('Hapus foto gagal', msg);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !isBusy && onClose()}
      preventClose={isBusy}
      size="sm"
      title="Foto Profil"
      description="Pilih foto berformat JPG, PNG, WebP, atau foto kamera HP. Gambar dikompresi otomatis sebelum diunggah."
      footer={
        <>
          <Button variant="secondary" disabled={isBusy} onClick={onClose}>
            Batal
          </Button>
          <Button
            variant="primary"
            data-testid="modal-avatar-save-btn"
            disabled={!selectedFile || isBusy || isOffline}
            loading={isUploading}
            leftIcon={<Upload className="w-4 h-4" />}
            onClick={() => void handleUpload()}
          >
            Simpan Foto
          </Button>
        </>
      }
    >
      <div className="flex flex-col items-center gap-4 py-1">
        <UserAvatar
          src={previewUrl ?? currentAvatarUrl}
          name={displayName}
          size="xl"
          variant="brand"
          previewable={false}
          className="ring-4 ring-brand-yn-blue/10"
        />

        <input
          ref={fileInputRef}
          type="file"
          data-testid="modal-avatar-file-input"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*"
          className="sr-only"
          onChange={(e) => void handleFileChange(e)}
        />

        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="modal-avatar-pick-btn"
            disabled={isBusy}
            loading={isProcessing}
            leftIcon={<Camera className="w-4 h-4" />}
            onClick={() => fileInputRef.current?.click()}
          >
            {selectedFile ? 'Ganti Pilihan Foto' : 'Pilih Foto'}
          </Button>

          {currentAvatarUrl && !selectedFile && (
            <Button
              type="button"
              variant="danger"
              size="sm"
              data-testid="modal-avatar-delete-btn"
              disabled={isBusy || isOffline}
              loading={isDeleting}
              leftIcon={<Trash2 className="w-4 h-4" />}
              onClick={() => void handleDelete()}
            >
              Hapus Foto
            </Button>
          )}
        </div>

        {fileNote && (
          <p className="font-mono text-mono-sm text-on-surface-muted text-center">
            {fileNote}
          </p>
        )}

        {errorMsg && (
          <div className="w-full rounded border border-error/30 bg-error-bg px-3 py-2 text-body-sm text-on-error-bg">
            {errorMsg}
          </div>
        )}
      </div>
    </Modal>
  );
}
