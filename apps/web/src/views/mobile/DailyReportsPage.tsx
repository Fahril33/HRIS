import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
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
import { Badge, Button, Card, CardContent, Input, Modal, QueryErrorState, Textarea, isSafeAvatarUrl, useToast } from '@/components/ui';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import {
  clearFormDraft,
  hasFormDraft,
  loadFormDraft,
  saveFormDraft,
} from '@/core/storage/formDraftCache';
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
  const [zoomPhoto, setZoomPhoto] = useState<{ url: string; caption: string; time?: string | null } | null>(null);
  const [editSummary, setEditSummary] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [itemTime, setItemTime] = useState('');
  const [itemPhotos, setItemPhotos] = useState<File[]>([]);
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

  const createDraftKey = 'modal:daily-report:create';
  const createHydratedRef = useRef(false);
  const createBaselineRef = useRef('');
  const detailDraftKey = selectedId ? `modal:daily-report:detail:${selectedId}` : null;
  const detailHydratedRef = useRef<string | null>(null);
  const detailBaselineRef = useRef('');

  useEffect(() => {
    if (!createOpen || !createHydratedRef.current) return;
    const draft = { reportDate, summaryInput };
    if (JSON.stringify(draft) === createBaselineRef.current) {
      clearFormDraft(createDraftKey);
    } else {
      saveFormDraft(createDraftKey, draft);
    }
  }, [createOpen, reportDate, summaryInput]);

  useEffect(() => {
    if (!detailDraftKey || detailHydratedRef.current !== detailDraftKey) return;
    const draft = { editSummary, itemDesc, itemTime };
    if (JSON.stringify(draft) === detailBaselineRef.current) {
      clearFormDraft(detailDraftKey);
    } else {
      saveFormDraft(detailDraftKey, draft);
    }
  }, [detailDraftKey, editSummary, itemDesc, itemTime]);

  const photoSeqRef = useRef(0);
  // Tracks a partially-uploaded activity item so retrying failed extra photos
  // never creates a duplicate activity item via POST /daily-reports/{id}/items.
  const pendingUploadItemRef = useRef<{
    reportId: string;
    itemId: string;
  } | null>(null);

  const resetItemForm = () => {
    photoSeqRef.current += 1;
    pendingUploadItemRef.current = null;
    setItemDesc('');
    setItemTime('');
    setItemPhotos([]);
    setItemPhotoHint(null);
    setItemFormError(null);
    setPhotoInputKey((k) => k + 1);
    if (photoInputRef.current) {
      photoInputRef.current.value = '';
    }
  };

  const handlePhotoFilesChange = async (files: FileList | null) => {
    const seq = ++photoSeqRef.current;
    if (!files || files.length === 0) return;
    const remainingSlots = Math.max(0, 5 - itemPhotos.length);
    const incoming = Array.from(files).slice(0, remainingSlots);
    if (incoming.length === 0) {
      toast.warning('Batas foto tercapai', 'Maksimal 5 foto dalam satu kali unggah kegiatan.');
      return;
    }
    setIsCompressingPhoto(true);
    setItemPhotoHint(`Mengoptimalkan ${incoming.length} foto...`);
    try {
      const processed: File[] = [];
      let totalSize = 0;
      for (const file of incoming) {
        const result = await compressImageFile(file, {
          maxBytes: Math.floor(1.5 * 1024 * 1024),
          maxDimension: 1600,
          allowPdf: false,
        });
        if (photoSeqRef.current !== seq) return;
        processed.push(result.file);
        totalSize += result.compressedSize;
      }
      setItemPhotos((prev) => [...prev, ...processed].slice(0, 5));
      setItemPhotoHint(
        `${processed.length} foto siap unggah (total ${formatFileSize(totalSize)})`,
      );
    } catch (err) {
      if (photoSeqRef.current !== seq) return;
      setItemPhotoHint(null);
      if (photoInputRef.current) {
        photoInputRef.current.value = '';
      }
      toast.error(
        'Foto tidak dapat diproses',
        err instanceof Error ? err.message : 'Pilih foto lain (JPG/PNG/WebP/HEIC).',
      );
    } finally {
      if (photoInputRef.current) {
        photoInputRef.current.value = '';
      }
      if (photoSeqRef.current === seq) {
        setIsCompressingPhoto(false);
      }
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
        { criticalOperation: 'mutation', lockKey: 'daily-report:create' },
      );
      // Backend CreateDailyReport currently ignores initial summary; persist it immediately if provided.
      // If PATCH fails due to flaky network, keep the created draft so user never duplicates POST.
      if (trimmedSummary && !created.summary) {
        try {
          const patched = await apiClient.patch<DailyReportDTO>(
            `/daily-reports/${created.id}`,
            { summary: trimmedSummary },
            { criticalOperation: 'mutation', lockKey: `daily-report:patch:${created.id}` },
          );
          return { report: patched, summarySaved: true };
        } catch {
          return { report: { ...created, summary: trimmedSummary }, summarySaved: false };
        }
      }
      return { report: created, summarySaved: true };
    },
    onSuccess: ({ report: created, summarySaved }) => {
      clearFormDraft(createDraftKey);
      if (summarySaved) {
        toast.success('Draft laporan harian dibuat');
      } else {
        toast.warning(
          'Draft dibuat, ringkasan belum tersimpan',
          'Koneksi sempat terganggu saat menyimpan ringkasan. Klik "Simpan Ringkasan" di detail laporan.',
        );
      }
      setCreateOpen(false);
      setSummaryInput('');
      openDetail(created);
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
        { criticalOperation: 'mutation', lockKey: `daily-report:patch:${payload.id}` },
      ),
    onSuccess: (updated, vars) => {
      if (vars.status === 'SUBMITTED') {
        clearFormDraft(`modal:daily-report:detail:${vars.id}`);
      } else {
        detailBaselineRef.current = JSON.stringify({
          editSummary: updated.summary ?? '',
          itemDesc: '',
          itemTime: '',
        });
        if (!itemDesc && !itemTime) {
          clearFormDraft(`modal:daily-report:detail:${vars.id}`);
        }
      }
      toast.success(
        vars.status === 'SUBMITTED' ? 'Laporan harian berhasil dikirim' : 'Ringkasan diperbarui',
      );
      if (selectedId === vars.id) {
        setEditSummary(updated.summary ?? '');
      }
      setConfirmAction(null);
      void queryClient.invalidateQueries({ queryKey: ['daily-reports'] });
      void queryClient.invalidateQueries({ queryKey: ['leaderboard'] });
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
      apiClient.del(`/daily-reports/${id}`, {
        criticalOperation: 'mutation',
        lockKey: `daily-report:delete:${id}`,
      }),
    onSuccess: (_data, id) => {
      clearFormDraft(`modal:daily-report:detail:${id}`);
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
    mutationFn: async (vars: {
      reportId: string;
      description: string;
      activityTime: string;
      photos: File[];
    }) => {
      if (vars.photos.length === 0) {
        return { uploadedCount: 0, partial: false, failedPhotos: [] as File[] };
      }

      const existing =
        pendingUploadItemRef.current?.reportId === vars.reportId
          ? pendingUploadItemRef.current
          : null;

      let itemId: string | null = existing?.itemId ?? null;
      let queue: File[] = [...vars.photos];
      let uploadedCount = 0;

      if (!itemId) {
        const [firstPhoto, ...rest] = queue;
        if (!firstPhoto) {
          return { uploadedCount: 0, partial: false, failedPhotos: [] as File[] };
        }
        const fd = new FormData();
        fd.append('description', vars.description);
        if (vars.activityTime) {
          fd.append('activity_time', vars.activityTime);
        }
        fd.append('photo', firstPhoto);
        const created = await apiClient.post<{ id?: string }>(
          `/daily-reports/${vars.reportId}/items`,
          fd,
          {
            criticalOperation: 'mutation',
            lockKey: `daily-report:add-item:${vars.reportId}`,
          },
        );
        itemId = created?.id ?? null;
        uploadedCount += 1;
        queue = rest;
        if (itemId && queue.length > 0) {
          pendingUploadItemRef.current = { reportId: vars.reportId, itemId };
        }
      }

      // Wave 7C: attach additional photos to the same activity item; keep only failed ones for retry.
      if (itemId && queue.length > 0) {
        for (let i = 0; i < queue.length; i++) {
          const extra = queue[i]!;
          const extraFd = new FormData();
          extraFd.append('photo', extra);
          try {
            await apiClient.post(
              `/daily-reports/${vars.reportId}/items/${itemId}/photos`,
              extraFd,
              { criticalOperation: 'mutation' },
            );
            uploadedCount += 1;
          } catch (err) {
            return {
              uploadedCount,
              partial: true,
              failedPhotos: queue.slice(i),
              error: err,
            };
          }
        }
      }

      pendingUploadItemRef.current = null;
      return { uploadedCount, partial: false, failedPhotos: [] as File[] };
    },
    onSuccess: (res, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['daily-reports'] });
      if (res.partial) {
        if (selectedId === vars.reportId) {
          setItemPhotos(res.failedPhotos);
          setItemPhotoHint(
            `Kegiatan sudah dibuat (${res.uploadedCount} foto tersimpan). ${res.failedPhotos.length} foto gagal diunggah — tekan "Unggah Item" untuk melanjutkan tanpa membuat kegiatan ganda.`,
          );
        }
        const detail =
          res.error instanceof ApiClientError
            ? res.error.message
            : 'Klik "Unggah Item" lagi untuk melanjutkan foto yang tersisa.';
        toast.warning(
          `Kegiatan tersimpan, ${res.failedPhotos.length} foto gagal`,
          detail,
        );
        return;
      }

      if (selectedId === vars.reportId) {
        detailBaselineRef.current = JSON.stringify({
          editSummary,
          itemDesc: '',
          itemTime: '',
        });
        resetItemForm();
      }
      toast.success(
        res.uploadedCount > 1
          ? `${res.uploadedCount} foto dokumentasi ditambahkan`
          : 'Dokumentasi kegiatan ditambahkan',
      );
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

  const deletePhotoMutation = useMutation({
    mutationFn: ({
      reportId,
      itemId,
      photoId,
    }: {
      reportId: string;
      itemId: string;
      photoId: string;
    }) =>
      apiClient.del(`/daily-reports/${reportId}/items/${itemId}/photos/${photoId}`, {
        criticalOperation: 'mutation',
      }),
    onSuccess: () => {
      toast.success('Foto dihapus');
      void queryClient.invalidateQueries({ queryKey: ['daily-reports'] });
    },
    onError: (err) => {
      toast.error(
        'Gagal menghapus foto',
        err instanceof ApiClientError ? err.message : 'Terjadi kesalahan.',
      );
    },
  });

  const deleteItemMutation = useMutation({
    mutationFn: ({ reportId, itemId }: { reportId: string; itemId: string }) =>
      apiClient.del(`/daily-reports/${reportId}/items/${itemId}`, {
        criticalOperation: 'mutation',
      }),
    onSuccess: (_data, vars) => {
      if (pendingUploadItemRef.current?.itemId === vars.itemId) {
        pendingUploadItemRef.current = null;
      }
      toast.success('Item kegiatan dihapus');
      setConfirmAction(null);
      void queryClient.invalidateQueries({ queryKey: ['daily-reports'] });
      void queryClient.invalidateQueries({ queryKey: ['leaderboard'] });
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
    const key = `modal:daily-report:detail:${rep.id}`;
    const base = { editSummary: rep.summary ?? '', itemDesc: '', itemTime: '' };
    const restored = hasFormDraft(key) ? loadFormDraft(key, base) : base;
    detailBaselineRef.current = JSON.stringify(base);
    resetItemForm();
    setSelectedId(rep.id);
    setEditSummary(restored.editSummary);
    setItemDesc(restored.itemDesc);
    setItemTime(restored.itemTime);
    detailHydratedRef.current = key;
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
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="w-3.5 h-3.5" />}
              onClick={() => {
                const base = { reportDate: settings?.max_allowed_date ?? '', summaryInput: '' };
                const restored = hasFormDraft(createDraftKey)
                  ? loadFormDraft(createDraftKey, base)
                  : base;
                createBaselineRef.current = JSON.stringify(base);
                setReportDate(restored.reportDate);
                setSummaryInput(restored.summaryInput);
                createHydratedRef.current = true;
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
                      · {rep.item_count} kegiatan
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
        onClose={() => !createMutation.isPending && setCreateOpen(false)}
        preventClose={createMutation.isPending}
        title="Buat Draft Laporan Harian"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={createMutation.isPending}
              onClick={() => setCreateOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="mobile-daily-report-create-form"
              variant="primary"
              loading={createMutation.isPending}
            >
              Buat Draft
            </Button>
          </>
        }
      >
        <form
          id="mobile-daily-report-create-form"
          noValidate
          className="flex flex-col gap-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (createMutation.isPending) return;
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
        </form>
      </Modal>

      {/* Detail & Items Modal */}
      <Modal
        open={Boolean(selectedId)}
        onClose={() => {
          if (
            confirmAction ||
            zoomPhoto ||
            addItemMutation.isPending ||
            patchMutation.isPending ||
            deleteReportMutation.isPending ||
            deleteItemMutation.isPending ||
            deletePhotoMutation.isPending ||
            isCompressingPhoto
          ) {
            return;
          }
          setZoomPhoto(null);
          setSelectedId(null);
          resetItemForm();
        }}
        preventClose={
          Boolean(confirmAction) ||
          Boolean(zoomPhoto) ||
          addItemMutation.isPending ||
          patchMutation.isPending ||
          deleteReportMutation.isPending ||
          deleteItemMutation.isPending ||
          deletePhotoMutation.isPending ||
          isCompressingPhoto
        }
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
                  {(activeReport.items ?? []).map((item, idx) => {
                    const itemWithPhotos = item as typeof item & {
                      photos?: Array<{
                        id: string | null;
                        photo_url?: string | null;
                        sort_order?: number;
                      }>;
                    };
                    const gallery =
                      Array.isArray(itemWithPhotos.photos) && itemWithPhotos.photos.length > 0
                        ? itemWithPhotos.photos.filter((p) => isSafeAvatarUrl(p.photo_url))
                        : isSafeAvatarUrl(item.photo_url)
                          ? [{ id: null as string | null, photo_url: item.photo_url }]
                          : [];
                    const primaryPhoto = gallery[0]?.photo_url ?? (isSafeAvatarUrl(item.photo_url) ? item.photo_url : null);

                    return (
                    <div
                      key={item.id}
                      className="rounded-md border border-border bg-surface-card overflow-hidden flex flex-col"
                    >
                      <div className="relative aspect-[16/10] bg-surface-muted overflow-hidden">
                        {primaryPhoto ? (
                          <button
                            type="button"
                            onClick={() =>
                              setZoomPhoto({
                                url: primaryPhoto,
                                caption: item.description,
                                time: item.activity_time,
                              })
                            }
                            className="w-full h-full block cursor-zoom-in group focus:outline-none"
                            aria-label={`Perbesar foto kegiatan ${idx + 1}`}
                          >
                            <img
                              src={primaryPhoto}
                              alt={item.description}
                              loading="lazy"
                              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                            />
                          </button>
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-body-sm text-outline">
                            Foto tidak tersedia
                          </div>
                        )}
                        <span className="pointer-events-none absolute top-2 left-2 rounded bg-slate-900/75 text-white px-2 py-0.5 font-mono text-[11px] tabular-nums">
                          #{idx + 1}
                          {item.activity_time ? ` · ${item.activity_time}` : ''}
                          {gallery.length > 1 ? ` · ${gallery.length} foto` : ''}
                        </span>
                      </div>
                      {gallery.length > 1 && (
                        <div className="px-2.5 pt-2 flex items-center gap-1.5 overflow-x-auto">
                          {gallery.map((ph, pIdx) => (
                            <div key={ph.id ?? `legacy-${pIdx}`} className="relative shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setZoomPhoto({
                                    url: ph.photo_url!,
                                    caption: `${item.description} (Foto ${pIdx + 1}/${gallery.length})`,
                                    time: item.activity_time,
                                  })
                                }
                                className="w-11 h-11 rounded border border-border overflow-hidden block cursor-zoom-in hover:border-accent"
                                aria-label={`Lihat foto ${pIdx + 1} kegiatan ${idx + 1}`}
                              >
                                <img
                                  src={ph.photo_url!}
                                  alt={`${item.description} #${pIdx + 1}`}
                                  loading="lazy"
                                  className="w-full h-full object-cover"
                                />
                              </button>
                              {activeReport.status === 'DRAFT' && ph.id && (
                                <button
                                  type="button"
                                  aria-label={`Hapus foto ${pIdx + 1}`}
                                  disabled={deletePhotoMutation.isPending}
                                  onClick={() =>
                                    deletePhotoMutation.mutate({
                                      reportId: activeReport.id,
                                      itemId: item.id,
                                      photoId: ph.id!,
                                    })
                                  }
                                  className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-error text-white text-[10px] leading-none flex items-center justify-center shadow"
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="p-3 flex items-start justify-between gap-2">
                        <p className="font-body text-body-sm text-on-surface leading-relaxed break-words min-w-0">
                          {item.description}
                        </p>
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
                    );
                  })}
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
                  if (addItemMutation.isPending || isCompressingPhoto || !selectedId) return;
                  setItemFormError(null);
                  const trimmedDesc = itemDesc.trim();
                  if (!trimmedDesc) {
                    setItemFormError('Deskripsi kegiatan wajib diisi.');
                    return;
                  }
                  if (itemPhotos.length === 0) {
                    setItemFormError('Pilih minimal 1 foto kegiatan.');
                    return;
                  }
                  addItemMutation.mutate({
                    reportId: selectedId,
                    description: trimmedDesc,
                    activityTime: itemTime.trim(),
                    photos: itemPhotos,
                  });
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
                        pendingUploadItemRef.current = null;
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
                      (Bisa pilih lebih dari 1 foto, maks. 5 foto • dikompresi otomatis maks. 1,5 MB)
                    </span>
                  </span>
                  <label className="flex items-center justify-between gap-3 rounded border border-dashed border-border bg-surface-card px-3.5 py-2.5 cursor-pointer hover:border-accent transition-colors">
                    <div className="flex items-center gap-2 min-w-0 text-body-sm text-on-surface-muted">
                      <Upload className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {itemPhotos.length > 0
                          ? `${itemPhotos.length} foto dipilih — klik untuk tambah foto lagi`
                          : 'Pilih 1 atau lebih foto kegiatan...'}
                      </span>
                    </div>
                    <input
                      key={photoInputKey}
                      ref={photoInputRef}
                      type="file"
                      multiple
                      accept="image/*,.heic,.heif"
                      disabled={isCompressingPhoto || itemPhotos.length >= 5}
                      onChange={(e) => {
                        setItemFormError(null);
                        void handlePhotoFilesChange(e.target.files);
                      }}
                      className="sr-only"
                    />
                  </label>
                  {itemPhotos.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1" data-testid="daily-report-multi-photo-list">
                      {itemPhotos.map((file, idx) => (
                        <span
                          key={`${file.name}-${idx}`}
                          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-card px-2.5 py-1 text-[11px] font-body text-on-surface"
                        >
                          <span className="truncate max-w-[140px]">{file.name}</span>
                          <button
                            type="button"
                            aria-label={`Hapus foto ${file.name}`}
                            onClick={() =>
                              setItemPhotos((prev) => {
                                const next = prev.filter((_, i) => i !== idx);
                                if (next.length === 0) pendingUploadItemRef.current = null;
                                return next;
                              })
                            }
                            className="text-outline hover:text-error"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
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
                    disabled={
                      addItemMutation.isPending ||
                      isCompressingPhoto ||
                      patchMutation.isPending ||
                      deleteItemMutation.isPending
                    }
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
                    disabled={
                      addItemMutation.isPending ||
                      isCompressingPhoto ||
                      deleteReportMutation.isPending ||
                      deleteItemMutation.isPending
                    }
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

      {/* Photo Lightbox Modal */}
      <Modal
        open={Boolean(zoomPhoto)}
        onClose={() => setZoomPhoto(null)}
        title={zoomPhoto?.time ? `Dokumentasi Kegiatan (${zoomPhoto.time})` : 'Dokumentasi Kegiatan'}
        size="lg"
        footer={
          <Button variant="secondary" size="sm" onClick={() => setZoomPhoto(null)}>
            Tutup
          </Button>
        }
      >
        {zoomPhoto && (
          <div className="flex flex-col gap-3">
            <img
              src={zoomPhoto.url}
              alt={zoomPhoto.caption}
              className="w-full max-h-[68vh] object-contain rounded-md bg-surface-muted border border-border"
            />
            {zoomPhoto.caption && (
              <p className="font-body text-body-sm text-on-surface leading-relaxed">
                {zoomPhoto.caption}
              </p>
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
                onClick={() => {
                  if (patchMutation.isPending) return;
                  patchMutation.mutate({
                    id: confirmAction.reportId,
                    summary: editSummary,
                    status: 'SUBMITTED',
                  });
                }}
              >
                Ya, Kirim Permanen
              </Button>
            )}
            {confirmAction?.type === 'delete-report' && (
              <Button
                variant="danger"
                size="sm"
                loading={deleteReportMutation.isPending}
                onClick={() => {
                  if (deleteReportMutation.isPending) return;
                  deleteReportMutation.mutate(confirmAction.reportId);
                }}
              >
                Ya, Hapus Draft
              </Button>
            )}
            {confirmAction?.type === 'delete-item' && (
              <Button
                variant="danger"
                size="sm"
                loading={deleteItemMutation.isPending}
                onClick={() => {
                  if (deleteItemMutation.isPending) return;
                  deleteItemMutation.mutate({
                    reportId: confirmAction.reportId,
                    itemId: confirmAction.itemId,
                  });
                }}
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
