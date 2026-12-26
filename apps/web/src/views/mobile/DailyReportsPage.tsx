import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Award,
  Camera,
  CheckCircle2,
  FileDown,
  FileText,
  Info,
  Lock,
  Plus,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { Badge, Button, Card, CardContent, Input, Modal, QueryErrorState, Textarea, useToast } from '@/components/ui';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { downloadBlob, formatDateShort } from '@/features/admin-ops/format';
import { formatDateTimeId } from '@/features/admin-hr/formatters';
import { compressImageFile, formatFileSize } from '@/features/mobile/imageCompression';
import type { DailyReportDTO, DailyReportSettingsData } from '@/features/daily-reports/types';

export function DailyReportsPage() {
  const toast = useToast();
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [reportDate, setReportDate] = useState('');
  const [summaryInput, setSummaryInput] = useState('');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editSummary, setEditSummary] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [itemTime, setItemTime] = useState('');
  const [itemPhoto, setItemPhoto] = useState<File | null>(null);
  const [itemPhotoHint, setItemPhotoHint] = useState<string | null>(null);
  const [isCompressingPhoto, setIsCompressingPhoto] = useState(false);
  const [photoInputKey, setPhotoInputKey] = useState(0);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [itemFormError, setItemFormError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    | { type: 'submit-report'; reportId: string }
    | { type: 'delete-report'; reportId: string }
    | { type: 'delete-item'; reportId: string; itemId: string; description: string }
    | null
  >(null);

  const resetItemForm = () => {
    setItemDesc('');
    setItemTime('');
    setItemPhoto(null);
    setItemPhotoHint(null);
    setItemFormError(null);
    setPhotoInputKey((k) => k + 1);
    if (photoInputRef.current) {
      photoInputRef.current.value = '';
    }
  };

  const handlePhotoFileChange = async (file: File | null) => {
    if (!file) {
      setItemPhoto(null);
      setItemPhotoHint(null);
      return;
    }
    setIsCompressingPhoto(true);
    setItemPhotoHint('Mengoptimalkan ukuran foto...');
    try {
      const result = await compressImageFile(file, {
        maxBytes: Math.floor(1.5 * 1024 * 1024),
        maxDimension: 1600,
        allowPdf: false,
      });
      setItemPhoto(result.file);
      setItemPhotoHint(
        result.wasCompressed
          ? `Dikompresi: ${formatFileSize(result.originalSize)} → ${formatFileSize(result.compressedSize)}`
          : `Ukuran siap unggah: ${formatFileSize(result.compressedSize)}`,
      );
    } catch (err) {
      setItemPhoto(null);
      setItemPhotoHint(null);
      if (photoInputRef.current) {
        photoInputRef.current.value = '';
      }
      toast.error(
        'Foto tidak dapat diproses',
        err instanceof Error ? err.message : 'Pilih foto lain (JPG/PNG/WebP/HEIC).',
      );
    } finally {
      setIsCompressingPhoto(false);
    }
  };

  const settingsQuery = useQuery({
    queryKey: ['daily-reports', 'settings'],
    queryFn: () => apiClient.get<DailyReportSettingsData>('/daily-reports/settings'),
  });

  const listQuery = useQuery({
    queryKey: ['daily-reports', 'my-list'],
    queryFn: () =>
      apiClient.getPaginated<DailyReportDTO[]>('/daily-reports', {
        query: { page: 1, limit: 30 },
      }),
  });

  const detailQuery = useQuery({
    queryKey: ['daily-reports', 'detail', selectedId],
    queryFn: () => apiClient.get<DailyReportDTO>(`/daily-reports/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const settings = settingsQuery.data;
  const reports = listQuery.data?.data ?? [];
  const activeReport = detailQuery.data;

  const createMutation = useMutation({
    mutationFn: async () => {
      const trimmedSummary = summaryInput.trim();
      const created = await apiClient.post<DailyReportDTO>(
        '/daily-reports',
        {
          report_date: reportDate || settings?.max_allowed_date || undefined,
          summary: trimmedSummary,
        },
        { criticalOperation: 'mutation' },
      );
      // Backend CreateDailyReport currently ignores initial summary; persist it immediately if provided.
      if (trimmedSummary && !created.summary) {
        return apiClient.patch<DailyReportDTO>(
          `/daily-reports/${created.id}`,
          { summary: trimmedSummary },
          { criticalOperation: 'mutation' },
        );
      }
      return created;
    },
    onSuccess: (created) => {
      toast.success('Draft laporan harian dibuat');
      setCreateOpen(false);
      setSummaryInput('');
      setSelectedId(created.id);
      setEditSummary(created.summary ?? '');
      void queryClient.invalidateQueries({ queryKey: ['daily-reports'] });
    },
    onError: (err) => {
      toast.error(
        'Gagal membuat laporan',
        err instanceof ApiClientError ? err.message : 'Periksa tanggal dan ringkasan.',
      );
    },
  });

  const patchMutation = useMutation({
    mutationFn: (payload: { id: string; summary?: string; status?: 'DRAFT' | 'SUBMITTED' }) =>
      apiClient.patch<DailyReportDTO>(
        `/daily-reports/${payload.id}`,
        {
          summary: payload.summary,
          status: payload.status,
        },
        { criticalOperation: 'mutation' },
      ),
    onSuccess: (updated, vars) => {
      toast.success(
        vars.status === 'SUBMITTED' ? 'Laporan harian berhasil dikirim' : 'Ringkasan diperbarui',
      );
      setEditSummary(updated.summary ?? '');
      setConfirmAction(null);
      void queryClient.invalidateQueries({ queryKey: ['daily-reports'] });
    },
    onError: (err) => {
      toast.error(
        'Gagal memperbarui laporan',
        err instanceof ApiClientError ? err.message : 'Terjadi kesalahan.',
      );
    },
  });

  const deleteReportMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient.del(`/daily-reports/${id}`, { criticalOperation: 'mutation' }),
    onSuccess: () => {
      toast.success('Draft laporan dihapus');
      setConfirmAction(null);
      setSelectedId(null);
      void queryClient.invalidateQueries({ queryKey: ['daily-reports'] });
    },
    onError: (err) => {
      toast.error(
        'Gagal menghapus draft',
        err instanceof ApiClientError ? err.message : 'Hanya draft yang dapat dihapus.',
      );
    },
  });

  const addItemMutation = useMutation({
    mutationFn: async () => {
      if (!selectedId) {
        throw new Error('Laporan belum dipilih.');
      }
      const trimmedDesc = itemDesc.trim();
      if (!trimmedDesc) {
        throw new Error('Deskripsi kegiatan wajib diisi.');
      }
      if (!itemPhoto) {
        throw new Error('Foto kegiatan wajib dipilih.');
      }
      const fd = new FormData();
      fd.append('description', trimmedDesc);
      if (itemTime.trim()) {
        fd.append('activity_time', itemTime.trim());
      }
      fd.append('photo', itemPhoto);
      return apiClient.post(`/daily-reports/${selectedId}/items`, fd, {
        criticalOperation: 'mutation',
      });
    },
    onSuccess: () => {
      toast.success('Dokumentasi kegiatan ditambahkan');
      resetItemForm();
      void queryClient.invalidateQueries({ queryKey: ['daily-reports'] });
    },
    onError: (err) => {
      toast.error(
        'Gagal menambah item',
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Periksa ukuran/format foto (maks 2 MB, JPG/PNG/WebP).',
      );
    },
  });

  const deleteItemMutation = useMutation({
    mutationFn: ({ reportId, itemId }: { reportId: string; itemId: string }) =>
      apiClient.del(`/daily-reports/${reportId}/items/${itemId}`, {
        criticalOperation: 'mutation',
      }),
    onSuccess: () => {
      toast.success('Item kegiatan dihapus');
      setConfirmAction(null);
      void queryClient.invalidateQueries({ queryKey: ['daily-reports'] });
    },
    onError: (err) => {
      toast.error(
        'Gagal menghapus item',
        err instanceof ApiClientError ? err.message : 'Terjadi kesalahan.',
      );
    },
  });

  const handleDownloadPdf = async (id: string) => {
    if (downloadingId) return;
    setDownloadingId(id);
    try {
      const { blob, filename } = await (await import('@/features/documents/pdf')).daily(id);
      downloadBlob(blob, filename ?? `laporan-harian-${id}.pdf`);
      toast.success('PDF siap', 'Unduhan dimulai. Periksa daftar unduhan browser.');
    } catch (err) {
      toast.error(
        'Gagal mengunduh PDF',
        err instanceof ApiClientError ? err.message : 'Terjadi kesalahan.',
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const openDetail = (rep: DailyReportDTO) => {
    setSelectedId(rep.id);
    setEditSummary(rep.summary ?? '');
    resetItemForm();
  };

  return (
    <div className="flex flex-col gap-3.5">
      <Card>
        <CardContent className="p-4 flex items-center justify-between gap-3">
          <div>
            <h1 className="font-title text-title-md text-on-surface-card">Laporan Harian</h1>
            <p className="font-body text-body-sm text-outline">
              {settings
                ? settings.backdate_enabled
                  ? `Backdate aktif (${formatDateShort(settings.min_allowed_date)} – ${formatDateShort(settings.max_allowed_date)})`
                  : `Tanggal aktif: ${formatDateShort(settings.max_allowed_date)}`
                : 'Catat aktivitas harian beserta foto dokumentasi.'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/m/leaderboard"
              className="inline-flex items-center gap-1.5 rounded border border-border bg-surface-card px-2.5 py-1.5 font-label text-label-sm text-on-surface hover:bg-surface-muted"
            >
              <Award className="w-3.5 h-3.5 text-accent" />
              Peringkat
            </Link>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="w-3.5 h-3.5" />}
              onClick={() => {
                setReportDate(settings?.max_allowed_date ?? '');
                setCreateOpen(true);
              }}
            >
              Buat
            </Button>
          </div>
        </CardContent>
      </Card>

      {listQuery.isLoading ? (
        <div className="flex flex-col gap-2.5">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="h-20 rounded-md bg-surface-muted animate-pulse" />
          ))}
        </div>
      ) : listQuery.isError ? (
        <Card>
          <QueryErrorState
            title="Gagal memuat laporan harian"
            message={
              listQuery.error instanceof ApiClientError
                ? listQuery.error.message
                : 'Terjadi gangguan saat mengambil daftar laporan harian Anda.'
            }
            onRetry={() => void listQuery.refetch()}
            isRetrying={listQuery.isFetching}
          />
        </Card>
      ) : reports.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center flex flex-col items-center gap-2">
            <FileText className="w-8 h-8 text-outline/50" />
            <p className="font-title text-title-md text-on-surface">Belum ada laporan harian</p>
            <p className="font-body text-body-sm text-outline">
              Tekan tombol &ldquo;Buat&rdquo; untuk memulai draft laporan kegiatan hari ini.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-2.5">
          {reports.map((rep) => (
            <Card key={rep.id}>
              <CardContent className="p-3.5 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => openDetail(rep)}
                  className="text-left flex-1 min-w-0 flex flex-col gap-1"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-label text-label-md text-on-surface-card">
                      {formatDateShort(rep.report_date)}
                    </span>
                    <Badge variant={rep.status === 'SUBMITTED' ? 'success' : 'warning'}>
                      {rep.status === 'SUBMITTED' ? 'Terkirim' : 'Draft'}
                    </Badge>
                    <span className="font-body text-body-sm text-outline">
                      · {rep.item_count} foto
                    </span>
                  </div>
                  <p className="font-body text-body-sm text-outline truncate">
                    {rep.summary || 'Belum ada ringkasan kegiatan'}
                  </p>
                </button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={Boolean(downloadingId)}
                loading={downloadingId === rep.id}
                  aria-label="Unduh PDF"
                  onClick={() => void handleDownloadPdf(rep.id)}
                >
                  <FileDown className="w-4 h-4 text-accent" />
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Buat Draft Laporan Harian"
      >
        <form
          noValidate
          className="flex flex-col gap-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!reportDate) {
              toast.error('Tanggal wajib diisi', 'Pilih tanggal laporan terlebih dahulu.');
              return;
            }
            createMutation.mutate();
          }}
        >
          <div className="rounded border border-info/30 bg-info-bg px-3 py-2 flex items-start gap-2 text-body-sm text-on-info-bg">
            <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Laporan dibuat sebagai <strong>Draft</strong>. Selama berstatus Draft, ringkasan bisa diubah dan foto kegiatan bisa ditambah atau dihapus. Setelah <strong>Kirim Laporan</strong>, data akan terkunci permanen.
            </span>
          </div>
          <Input
            label="Tanggal Laporan"
            type="date"
            required
            min={settings?.min_allowed_date}
            max={settings?.max_allowed_date}
            value={reportDate}
            onChange={(e) => setReportDate(e.target.value)}
          />
          <Textarea
            id="dr-summary"
            label="Ringkasan Kegiatan (Opsional)"
            rows={3}
            maxLength={4000}
            placeholder="Ringkasan singkat pekerjaan hari ini..."
            value={summaryInput}
            onChange={(e) => setSummaryInput(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Batal
            </Button>
            <Button type="submit" variant="primary" loading={createMutation.isPending}>
              Buat Draft
            </Button>
          </div>
        </form>
      </Modal>

      {/* Detail & Items Modal */}
      <Modal
        open={Boolean(selectedId)}
        onClose={() => {
          if (confirmAction) return;
          setSelectedId(null);
          resetItemForm();
        }}
        closeOnBackdrop={!confirmAction}
        closeOnEscape={!confirmAction}
        title={
          activeReport
            ? `Laporan ${formatDateShort(activeReport.report_date)}`
            : 'Detail Laporan Harian'
        }
        size="lg"
      >
        {detailQuery.isLoading ? (
          <div className="py-8 text-center font-body text-body-sm text-outline">
            Memuat detail laporan...
          </div>
        ) : detailQuery.isError || !activeReport ? (
          <QueryErrorState
            title="Gagal memuat detail laporan"
            message={
              detailQuery.error instanceof ApiClientError
                ? detailQuery.error.message
                : 'Detail laporan harian tidak dapat dimuat. Silakan coba lagi.'
            }
            onRetry={() => void detailQuery.refetch()}
            isRetrying={detailQuery.isFetching}
          />
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <Badge variant={activeReport.status === 'SUBMITTED' ? 'success' : 'warning'}>
                {activeReport.status === 'SUBMITTED' ? 'Sudah Dikirim' : 'Draft (Bisa Diedit)'}
              </Badge>
              <Button
                variant="secondary"
                size="sm"
                disabled={Boolean(downloadingId)}
                loading={downloadingId === activeReport.id}
                leftIcon={<FileDown className="w-3.5 h-3.5" />}
                onClick={() => void handleDownloadPdf(activeReport.id)}
              >
                Unduh PDF
              </Button>
            </div>

            {activeReport.status === 'DRAFT' ? (
              <div className="flex flex-col gap-2">
                <Textarea
                  id="dr-edit-summary"
                  label="Ringkasan Hari Ini"
                  rows={2}
                  maxLength={4000}
                  value={editSummary}
                  onChange={(e) => setEditSummary(e.target.value)}
                  hint="Ringkasan masih dapat diperbarui selama laporan berstatus Draft."
                />
                <div className="flex justify-end">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={patchMutation.isPending}
                    onClick={() =>
                      patchMutation.mutate({ id: activeReport.id, summary: editSummary })
                    }
                  >
                    Simpan Ringkasan
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <div className="rounded border border-info/30 bg-info-bg px-3 py-2 flex items-start gap-2 text-body-sm text-on-info-bg">
                  <Lock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Laporan sudah dikirim dan <strong>terkunci permanen</strong>. Ringkasan maupun dokumentasi kegiatan tidak dapat diubah atau dihapus lagi.
                  </span>
                </div>
                <div className="rounded border border-border bg-surface p-3 text-body-sm text-on-surface">
                  {activeReport.summary || 'Tidak ada ringkasan.'}
                </div>
              </div>
            )}

            {/* Activity Items */}
            <div className="flex flex-col gap-2.5">
              <h3 className="font-title text-title-sm text-on-surface-card">
                Dokumentasi Kegiatan ({activeReport.items?.length ?? 0}/10)
              </h3>
              {(activeReport.items ?? []).length === 0 ? (
                <p className="font-body text-body-sm text-outline">
                  Belum ada foto kegiatan yang ditambahkan.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(activeReport.items ?? []).map((item) => (
                    <div
                      key={item.id}
                      className="rounded border border-border bg-surface p-2.5 flex flex-col gap-2"
                    >
                      {item.photo_url ? (
                        <img
                          src={item.photo_url}
                          alt={item.description}
                          className="w-full h-36 object-cover rounded bg-surface-muted"
                        />
                      ) : (
                        <div className="w-full h-36 rounded bg-surface-muted flex items-center justify-center text-body-sm text-outline">
                          Foto tidak tersedia
                        </div>
                      )}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          {item.activity_time && (
                            <span className="font-mono text-[11px] text-accent block">
                              {item.activity_time}
                            </span>
                          )}
                          <p className="font-body text-body-sm text-on-surface break-words">
                            {item.description}
                          </p>
                        </div>
                        {activeReport.status === 'DRAFT' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label="Hapus item"
                            loading={deleteItemMutation.isPending}
                            onClick={() =>
                              setConfirmAction({
                                type: 'delete-item',
                                reportId: activeReport.id,
                                itemId: item.id,
                                description: item.description,
                              })
                            }
                          >
                            <Trash2 className="w-3.5 h-3.5 text-error" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {activeReport.status === 'DRAFT' && (activeReport.items?.length ?? 0) >= 10 && (
                <div className="rounded border border-info/30 bg-info-bg px-3 py-2 flex items-start gap-2 text-body-sm text-on-info-bg">
                  <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Batas maksimal 10 foto kegiatan telah tercapai. Hapus salah satu item jika ingin mengganti dokumentasi.
                  </span>
                </div>
              )}
            </div>

            {activeReport.status === 'DRAFT' && (activeReport.items?.length ?? 0) < 10 && (
              <form
                noValidate
                className="rounded border border-border bg-surface p-3 flex flex-col gap-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  setItemFormError(null);
                  if (!itemDesc.trim()) {
                    setItemFormError('Deskripsi kegiatan wajib diisi.');
                    return;
                  }
                  if (!itemPhoto) {
                    setItemFormError('Foto kegiatan wajib dipilih.');
                    return;
                  }
                  addItemMutation.mutate();
                }}
              >
                <span className="font-label text-label-md text-on-surface-card flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-accent" />
                  Tambah Foto Kegiatan
                </span>
                <p className="font-body text-body-sm text-outline">
                  Item yang sudah diunggah tidak dapat diedit; untuk merevisi, hapus item lalu unggah ulang selama laporan masih berstatus Draft.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2">
                    <Input
                      label="Deskripsi Kegiatan"
                      required
                      maxLength={1000}
                      placeholder="cth: Patroli area pos utara"
                      value={itemDesc}
                      onChange={(e) => {
                        setItemDesc(e.target.value);
                        if (itemFormError) setItemFormError(null);
                      }}
                    />
                  </div>
                  <Input
                    label="Jam (Opsional)"
                    type="time"
                    value={itemTime}
                    onChange={(e) => setItemTime(e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="font-label text-label-md text-on-surface-card">
                    Foto Dokumentasi <span className="text-error">*</span>{' '}
                    <span className="font-body text-body-sm text-outline">
                      (JPG/PNG/WebP/HEIC • dikompresi otomatis maks. 1,5 MB)
                    </span>
                  </span>
                  <label className="flex items-center justify-between gap-3 rounded border border-dashed border-border bg-surface-card px-3.5 py-2.5 cursor-pointer hover:border-accent transition-colors">
                    <div className="flex items-center gap-2 min-w-0 text-body-sm text-on-surface-muted">
                      <Upload className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {itemPhoto ? itemPhoto.name : 'Pilih foto kegiatan...'}
                      </span>
                    </div>
                    <input
                      key={photoInputKey}
                      ref={photoInputRef}
                      type="file"
                      accept="image/*,.heic,.heif"
                      disabled={isCompressingPhoto}
                      onChange={(e) => {
                        setItemFormError(null);
                        void handlePhotoFileChange(e.target.files?.[0] ?? null);
                      }}
                      className="sr-only"
                    />
                  </label>
                </div>
                {itemPhotoHint && (
                  <p className="font-body text-body-sm text-outline">{itemPhotoHint}</p>
                )}
                {itemFormError && (
                  <p role="alert" className="font-body text-body-sm text-error">
                    {itemFormError}
                  </p>
                )}
                <div className="flex justify-end">
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    disabled={isCompressingPhoto}
                    loading={addItemMutation.isPending || isCompressingPhoto}
                  >
                    {isCompressingPhoto ? 'Mengompresi...' : 'Unggah Item'}
                  </Button>
                </div>
              </form>
            )}

            {activeReport.status === 'DRAFT' && (
              <div className="flex flex-col gap-2.5 pt-2 border-t border-border">
                <div className="rounded border border-warning/30 bg-warning-bg px-3 py-2 flex items-start gap-2 text-body-sm text-on-warning-bg">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Setelah klik <strong>Kirim Laporan</strong>, laporan akan terkunci permanen dan tidak bisa diedit atau dihapus lagi.
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    variant="danger"
                    size="sm"
                    loading={deleteReportMutation.isPending}
                    leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                    onClick={() =>
                      setConfirmAction({ type: 'delete-report', reportId: activeReport.id })
                    }
                  >
                    Hapus Draft
                  </Button>
                  <Button
                    variant="primary"
                    size="md"
                    loading={patchMutation.isPending}
                    leftIcon={<Send className="w-4 h-4" />}
                    onClick={() =>
                      setConfirmAction({ type: 'submit-report', reportId: activeReport.id })
                    }
                  >
                    Kirim Laporan
                  </Button>
                </div>
              </div>
            )}

            {activeReport.status === 'SUBMITTED' && activeReport.submitted_at && (
              <div className="flex items-center gap-1.5 text-body-sm text-on-success-bg">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Dikirim pada {formatDateTimeId(activeReport.submitted_at)}</span>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Confirmation Modal for Irreversible Actions */}
      <Modal
        open={Boolean(confirmAction)}
        closeOnBackdrop={
          !(
            patchMutation.isPending ||
            deleteReportMutation.isPending ||
            deleteItemMutation.isPending
          )
        }
        closeOnEscape={
          !(
            patchMutation.isPending ||
            deleteReportMutation.isPending ||
            deleteItemMutation.isPending
          )
        }
        onClose={() => {
          if (
            !patchMutation.isPending &&
            !deleteReportMutation.isPending &&
            !deleteItemMutation.isPending
          ) {
            setConfirmAction(null);
          }
        }}
        title={
          confirmAction?.type === 'submit-report'
            ? 'Kirim Laporan Harian?'
            : confirmAction?.type === 'delete-report'
              ? 'Hapus Draft Laporan?'
              : 'Hapus Item Kegiatan?'
        }
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={
                patchMutation.isPending ||
                deleteReportMutation.isPending ||
                deleteItemMutation.isPending
              }
              onClick={() => setConfirmAction(null)}
            >
              Batal
            </Button>
            {confirmAction?.type === 'submit-report' && (
              <Button
                variant="primary"
                size="sm"
                loading={patchMutation.isPending}
                onClick={() =>
                  patchMutation.mutate({
                    id: confirmAction.reportId,
                    summary: editSummary,
                    status: 'SUBMITTED',
                  })
                }
              >
                Ya, Kirim Permanen
              </Button>
            )}
            {confirmAction?.type === 'delete-report' && (
              <Button
                variant="danger"
                size="sm"
                loading={deleteReportMutation.isPending}
                onClick={() => deleteReportMutation.mutate(confirmAction.reportId)}
              >
                Ya, Hapus Draft
              </Button>
            )}
            {confirmAction?.type === 'delete-item' && (
              <Button
                variant="danger"
                size="sm"
                loading={deleteItemMutation.isPending}
                onClick={() =>
                  deleteItemMutation.mutate({
                    reportId: confirmAction.reportId,
                    itemId: confirmAction.itemId,
                  })
                }
              >
                Ya, Hapus Item
              </Button>
            )}
          </>
        }
      >
        <p className="font-body text-body-sm text-on-surface-muted">
          {confirmAction?.type === 'submit-report'
            ? 'Laporan yang sudah dikirim akan terkunci permanen. Pastikan ringkasan dan seluruh dokumentasi kegiatan sudah benar.'
            : confirmAction?.type === 'delete-report'
              ? 'Seluruh draft laporan beserta foto kegiatan di dalamnya akan dihapus permanen dan tidak dapat dipulihkan.'
              : `Item dokumentasi "${confirmAction?.description ?? ''}" akan dihapus dari draft laporan ini.`}
        </p>
      </Modal>
    </div>
  );
}

export default DailyReportsPage;
