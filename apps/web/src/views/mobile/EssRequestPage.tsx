import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  Clock,
  ExternalLink,
  FileText,
  Paperclip,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ESS_ATTACHMENT_MAX_BYTES,
  ESS_ATTACHMENT_MIME_TYPES,
  ESS_STATUS_LABELS,
  ESS_TYPES,
  ESS_TYPE_LABELS,
  EssRequestCreateSchema,
  STORAGE_BUCKETS,
  buildEssAttachmentPath,
  calcOvertimeHours,
  daysBetweenInclusive,
  type EssStatus,
  type EssType,
  type LeaveBalance,
} from '@hris/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  Input,
  Modal,
  Select,
  Textarea,
  useToast,
} from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useConnection } from '@/core/connection/ConnectionProvider';
import { getLocalTodayIso } from '@/features/admin-ops/format';
import {
  formatDateRangeId,
  formatMediumDateId,
  getEssStatusBadgeVariant,
  getEssTypeBadgeVariant,
} from '@/features/mobile/formatters';
import { useSignedStorageUrl } from '@/features/mobile/SignedStorageImage';
import type { EssRequestRecord } from '@/features/mobile/types';
import { requireSupabase } from '@/lib/supabase';

type StatusFilter = 'all' | 'pending' | 'approved' | 'rejected';

const STATUS_TABS: Array<{ key: StatusFilter; label: string }> = [
  { key: 'all', label: 'Semua' },
  { key: 'pending', label: 'Menunggu' },
  { key: 'approved', label: 'Disetujui' },
  { key: 'rejected', label: 'Ditolak' },
];

const ALLOWED_ESS_MIMES = new Set<string>(ESS_ATTACHMENT_MIME_TYPES);

export function EssRequestPage() {
  const { user } = useAuth();
  const { isOffline } = useConnection();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<EssRequestRecord | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<{
    path: string;
    title: string;
  } | null>(null);

  // Form state
  const todayIso = useMemo(() => getLocalTodayIso(), []);
  const [reqType, setReqType] = useState<EssType>('annual_leave');
  const [startDate, setStartDate] = useState<string>(todayIso);
  const [endDate, setEndDate] = useState<string>(todayIso);
  const [startTime, setStartTime] = useState<string>('17:00');
  const [endTime, setEndTime] = useState<string>('19:00');
  const [reason, setReason] = useState<string>('');
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);

  const currentYear = new Date().getFullYear();

  const { data: balance } = useQuery({
    queryKey: ['ess', 'balance', currentYear],
    queryFn: () =>
      apiClient.get<LeaveBalance>('/ess/balance', {
        query: { year: currentYear },
      }),
  });

  const { data: requests = [], isLoading } = useQuery({
    queryKey: ['ess', 'list', statusFilter],
    queryFn: () =>
      apiClient.get<EssRequestRecord[]>('/ess', {
        query: {
          page_size: 50,
          status: statusFilter === 'all' ? undefined : (statusFilter as EssStatus),
        },
      }),
  });

  const { data: signedAttachment, isLoading: loadingAttachment } = useSignedStorageUrl(
    'ess-attachments',
    previewAttachment?.path,
    Boolean(previewAttachment?.path),
  );

  const overtimeHoursPreview = useMemo(() => {
    if (reqType !== 'overtime' || !startTime || !endTime) return null;
    return calcOvertimeHours(startTime, endTime);
  }, [reqType, startTime, endTime]);

  const leaveDaysPreview = useMemo(() => {
    if (reqType === 'overtime' || !startDate || !endDate || endDate < startDate) return null;
    return daysBetweenInclusive(startDate, endDate);
  }, [reqType, startDate, endDate]);

  const resetForm = () => {
    setReqType('annual_leave');
    setStartDate(todayIso);
    setEndDate(todayIso);
    setStartTime('17:00');
    setEndTime('19:00');
    setReason('');
    setAttachmentFile(null);
    setFormError(null);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setAttachmentFile(null);
      return;
    }
    if (!ALLOWED_ESS_MIMES.has(file.type)) {
      toast.error('Format file tidak didukung', 'Lampiran harus berupa PDF, JPG, atau PNG.');
      e.target.value = '';
      return;
    }
    if (file.size > ESS_ATTACHMENT_MAX_BYTES) {
      toast.error('Ukuran file terlalu besar', 'Ukuran lampiran maksimal 2 MB.');
      e.target.value = '';
      return;
    }
    setAttachmentFile(file);
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (isOffline) {
      setFormError('Pengajuan tidak dapat dikirim saat perangkat offline.');
      return;
    }

    const effectiveEndDate = reqType === 'overtime' ? startDate : endDate;
    const rawPayload = {
      type: reqType,
      start_date: startDate,
      end_date: effectiveEndDate,
      start_time: reqType === 'overtime' ? startTime : null,
      end_time: reqType === 'overtime' ? endTime : null,
      reason: reason.trim(),
      attachment_path: null as string | null,
    };

    const parsed = EssRequestCreateSchema.safeParse(rawPayload);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Periksa kembali isian formulir Anda.');
      return;
    }

    try {
      setIsSubmitting(true);
      let uploadedPath: string | null = null;

      if (attachmentFile && user) {
        const supabase = requireSupabase();
        const path = buildEssAttachmentPath(user.id, attachmentFile.name);
        const { error: uploadErr } = await supabase.storage
          .from(STORAGE_BUCKETS.essAttachments)
          .upload(path, attachmentFile, {
            contentType: attachmentFile.type,
            upsert: false,
          });
        if (uploadErr) {
          throw new Error(`Gagal mengunggah lampiran: ${uploadErr.message}`);
        }
        uploadedPath = path;
      }

      await apiClient.post<EssRequestRecord>(
        '/ess',
        {
          ...rawPayload,
          attachment_path: uploadedPath,
        },
        {
          lockKey: 'ess:create',
          criticalOperation: 'mutation',
        },
      );

      toast.success('Pengajuan terkirim', 'Pengajuan ESS Anda sedang menunggu persetujuan admin.');
      setCreateOpen(false);
      resetForm();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['ess'] }),
      ]);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Gagal mengirim pengajuan ESS.';
      setFormError(msg);
      toast.error('Gagal mengajukan ESS', msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    try {
      setIsCancelling(true);
      await apiClient.patch<EssRequestRecord>(`/ess/${cancelTarget.id}/cancel`, undefined, {
        lockKey: `ess:cancel:${cancelTarget.id}`,
        criticalOperation: 'mutation',
      });
      toast.success('Pengajuan dibatalkan', 'Pengajuan ESS berhasil dibatalkan.');
      setCancelTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['ess'] });
    } catch (err) {
      toast.error(
        'Gagal membatalkan',
        err instanceof ApiClientError ? err.message : 'Terjadi kesalahan saat membatalkan.',
      );
    } finally {
      setIsCancelling(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Top Quota Banner */}
      <Card>
        <CardContent className="p-4 flex items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="font-body text-body-sm text-outline">Kuota Tersedia</span>
            <p className="font-title text-title-md text-on-surface-card tabular-nums">
              Sisa Cuti Tahunan: {balance?.remaining ?? '-'} Hari
            </p>
            {balance && (
              <span className="font-body text-body-sm text-outline tabular-nums">
                Kuota {balance.quota} • Terpakai {balance.used} • Menunggu {balance.pending}
              </span>
            )}
          </div>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="w-4 h-4" />}
            disabled={isOffline}
            onClick={() => {
              resetForm();
              setCreateOpen(true);
            }}
            className="shrink-0"
          >
            Ajukan Baru
          </Button>
        </CardContent>
      </Card>

      {/* Segmented Control / Tabs */}
      <div
        role="tablist"
        aria-label="Filter status pengajuan"
        className="grid grid-cols-4 bg-surface-muted p-1 rounded border border-border gap-1"
      >
        {STATUS_TABS.map((tab) => {
          const active = statusFilter === tab.key;
          return (
            <button
              key={tab.key}
              role="tab"
              aria-selected={active}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`py-1.5 px-2 rounded-sm font-label text-label-md transition-colors duration-state-change ${
                active
                  ? 'bg-surface-card text-on-surface-card shadow-sm'
                  : 'text-on-surface-muted hover:text-on-surface'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Request Cards */}
      <section aria-label="Daftar Pengajuan ESS" className="flex flex-col gap-3">
        {isLoading ? (
          <div className="flex flex-col gap-3">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-28 rounded-md border border-border bg-surface-card animate-pulse"
              />
            ))}
          </div>
        ) : requests.length === 0 ? (
          <Card>
            <EmptyState
              icon={<FileText className="w-5 h-5" />}
              title="Belum Ada Pengajuan ESS"
              description="Ajukan cuti, izin, sakit, atau lembur menggunakan tombol Ajukan Baru."
            />
          </Card>
        ) : (
          requests.map((item) => {
            const attachmentLabel = item.attachment_path
              ? item.attachment_path.split('/').pop()?.replace(/^\d+-/, '') ?? 'Lampiran'
              : null;

            return (
              <Card key={item.id}>
                <CardContent className="p-4 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant={getEssTypeBadgeVariant(item.type)} size="md">
                      {ESS_TYPE_LABELS[item.type]}
                    </Badge>
                    <Badge variant={getEssStatusBadgeVariant(item.status)} size="md">
                      {ESS_STATUS_LABELS[item.status]}
                    </Badge>
                  </div>

                  <div className="flex flex-col gap-1">
                    <p className="font-title text-title-md text-on-surface-card tabular-nums">
                      {item.type === 'overtime'
                        ? `${formatMediumDateId(item.start_date)} (${item.total_hours ?? '-'} Jam)`
                        : `${formatDateRangeId(item.start_date, item.end_date)}${
                            item.total_days ? ` (${item.total_days} Hari)` : ''
                          }`}
                    </p>
                    <p className="font-body text-body-sm text-on-surface-muted text-pretty">
                      {item.reason}
                    </p>
                  </div>

                  {item.review_notes && (
                    <div className="rounded bg-surface-muted px-3 py-2 text-body-sm text-on-surface-muted">
                      <span className="font-label text-label-sm text-on-surface">
                        Catatan Admin:{' '}
                      </span>
                      {item.review_notes}
                    </div>
                  )}

                  {(attachmentLabel || item.status === 'pending') && (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-border">
                      {attachmentLabel && item.attachment_path ? (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewAttachment({
                              path: item.attachment_path!,
                              title: attachmentLabel,
                            })
                          }
                          className="inline-flex items-center gap-1.5 text-accent hover:underline font-label text-label-sm min-w-0"
                        >
                          <Paperclip className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{attachmentLabel}</span>
                        </button>
                      ) : (
                        <span />
                      )}

                      {item.status === 'pending' && (
                        <button
                          type="button"
                          disabled={isOffline}
                          onClick={() => setCancelTarget(item)}
                          className="inline-flex items-center gap-1 text-error hover:underline font-label text-label-sm shrink-0 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Batalkan</span>
                        </button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })
        )}
      </section>

      {/* Create ESS Request Modal */}
      <Modal
        open={createOpen}
        onClose={() => {
          if (!isSubmitting) setCreateOpen(false);
        }}
        title="Pengajuan ESS Baru"
        description="Pilih jenis pengajuan dan lengkapi rincian tanggal serta alasan."
        size="md"
        closeOnBackdrop={!isSubmitting}
      >
        <form onSubmit={(e) => void handleCreateSubmit(e)} className="flex flex-col gap-4">
          <Select
            label="Jenis Pengajuan"
            required
            value={reqType}
            onChange={(e) => {
              const next = e.target.value as EssType;
              setReqType(next);
              if (next === 'overtime') {
                setEndDate(startDate);
              }
            }}
            options={ESS_TYPES.map((t) => ({
              value: t,
              label: ESS_TYPE_LABELS[t],
            }))}
          />

          {reqType === 'overtime' ? (
            <>
              <Input
                label="Tanggal Lembur"
                type="date"
                required
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setEndDate(e.target.value);
                }}
              />
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Jam Mulai"
                  type="time"
                  required
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
                <Input
                  label="Jam Selesai"
                  type="time"
                  required
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
              {overtimeHoursPreview !== null && (
                <div className="rounded bg-accent-bg border border-accent/20 px-3 py-2 flex items-center justify-between text-body-sm text-on-accent-bg">
                  <span className="inline-flex items-center gap-1.5 font-label">
                    <Clock className="w-4 h-4" aria-hidden="true" />
                    Durasi Lembur Otomatis
                  </span>
                  <span className="font-mono text-mono-sm font-semibold tabular-nums">
                    {overtimeHoursPreview} Jam
                    {overtimeHoursPreview > 12 ? ' (Maks 12 jam!)' : ''}
                  </span>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Tanggal Mulai"
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    if (endDate < e.target.value) setEndDate(e.target.value);
                  }}
                />
                <Input
                  label="Tanggal Selesai"
                  type="date"
                  required
                  min={startDate}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </div>
              {leaveDaysPreview !== null && (
                <div className="rounded bg-surface-muted px-3 py-2 flex items-center justify-between text-body-sm text-on-surface-muted">
                  <span className="inline-flex items-center gap-1.5 font-label">
                    <Calendar className="w-4 h-4" aria-hidden="true" />
                    Rentang Kalender
                  </span>
                  <span className="font-mono text-mono-sm tabular-nums">
                    {leaveDaysPreview} Hari
                  </span>
                </div>
              )}
            </>
          )}

          <Textarea
            label="Alasan / Keterangan"
            required
            rows={3}
            maxLength={1000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Jelaskan keperluan cuti, sakit, izin, atau penugasan lembur (min. 5 karakter)..."
          />

          <div className="flex flex-col gap-1.5">
            <label className="font-label text-label-md text-on-surface">
              Lampiran Pendukung{' '}
              <span className="font-body text-body-sm text-outline">
                ({reqType === 'sick' || reqType === 'paid_permit' ? 'Disarankan' : 'Opsional'} • PDF/JPG/PNG maks. 2 MB)
              </span>
            </label>
            <label className="flex items-center justify-between gap-3 rounded border border-dashed border-border bg-surface px-3.5 py-2.5 cursor-pointer hover:border-accent transition-colors duration-state-change">
              <div className="flex items-center gap-2 min-w-0 text-body-sm text-on-surface-muted">
                <Upload className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {attachmentFile ? attachmentFile.name : 'Pilih surat dokter / dokumen izin...'}
                </span>
              </div>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                onChange={handleFileChange}
                className="sr-only"
              />
              {attachmentFile && (
                <span className="font-mono text-mono-sm text-outline shrink-0">
                  {Math.round(attachmentFile.size / 1024)} KB
                </span>
              )}
            </label>
          </div>

          {formError && (
            <div className="rounded bg-error-bg border border-error/30 px-3 py-2 text-body-sm text-on-error-bg">
              {formError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border">
            <Button
              variant="secondary"
              disabled={isSubmitting}
              onClick={() => setCreateOpen(false)}
            >
              Batal
            </Button>
            <Button type="submit" variant="primary" loading={isSubmitting}>
              Kirim Pengajuan
            </Button>
          </div>
        </form>
      </Modal>

      {/* Cancel Confirmation Modal */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => {
          if (!isCancelling) setCancelTarget(null);
        }}
        title="Batalkan Pengajuan ESS?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={isCancelling} onClick={() => setCancelTarget(null)}>
              Tidak
            </Button>
            <Button
              variant="danger"
              loading={isCancelling}
              onClick={() => void handleConfirmCancel()}
            >
              Ya, Batalkan
            </Button>
          </>
        }
      >
        <p className="font-body text-body-md text-on-surface-muted">
          Pengajuan <span className="font-label text-on-surface">{cancelTarget ? ESS_TYPE_LABELS[cancelTarget.type] : ''}</span> yang masih menunggu akan dibatalkan dan tidak diproses admin.
        </p>
      </Modal>

      {/* Attachment Signed URL Preview Modal */}
      <Modal
        open={Boolean(previewAttachment)}
        onClose={() => setPreviewAttachment(null)}
        title={previewAttachment?.title ?? 'Lampiran Pengajuan'}
        size="md"
      >
        {loadingAttachment ? (
          <div className="h-48 rounded bg-surface-muted animate-pulse" />
        ) : signedAttachment?.signed_url ? (
          <div className="flex flex-col gap-3">
            {previewAttachment?.path.toLowerCase().endsWith('.pdf') ? (
              <div className="rounded border border-border bg-surface p-5 flex flex-col items-center text-center gap-3">
                <FileText className="w-10 h-10 text-accent" aria-hidden="true" />
                <p className="font-body text-body-md text-on-surface">
                  Dokumen PDF siap dibuka melalui tautan aman sementara.
                </p>
                <a
                  href={signedAttachment.signed_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 font-label text-label-md text-accent hover:underline"
                >
                  <span>Buka Dokumen PDF</span>
                  <ExternalLink className="w-4 h-4" aria-hidden="true" />
                </a>
              </div>
            ) : (
              <img
                src={signedAttachment.signed_url}
                alt={previewAttachment?.title ?? 'Lampiran ESS'}
                className="w-full rounded border border-border object-contain max-h-[60vh]"
              />
            )}
          </div>
        ) : (
          <p className="font-body text-body-sm text-error">
            Gagal memuat tautan lampiran. Coba beberapa saat lagi.
          </p>
        )}
      </Modal>
    </div>
  );
}

export default EssRequestPage;
