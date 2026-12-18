import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  Download,
  ExternalLink,
  FileText,
  Paperclip,
  Pencil,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  APPROVAL_STATUSES,
  APPROVAL_STATUS_LABELS,
  ESS_ATTACHMENT_MAX_BYTES,
  ESS_ATTACHMENT_MIME_TYPES,
  LEAVE_CATEGORIES,
  LEAVE_CATEGORY_LABELS,
  LeaveRequestFormSchema,
  daysBetweenInclusive,
  type ApprovalStatus,
  type LeaveCategory,
  type LeaveQuotaItem,
  type LeaveRequestItem,
  type LeaveType,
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
  APPROVAL_STATUS_BADGE_VARIANT,
  LEAVE_CATEGORY_BADGE_VARIANT,
  downloadLeaveLetterPdf,
  extractAttachmentName,
  isPdfAttachment,
} from '@/features/ess/leaveHelpers';
import { formatDateRangeId } from '@/features/mobile/formatters';

type StatusFilter = 'ALL' | ApprovalStatus;

const STATUS_TABS: Array<{ key: StatusFilter; label: string }> = [
  { key: 'ALL', label: 'Semua' },
  ...APPROVAL_STATUSES.map((status) => ({
    key: status,
    label: APPROVAL_STATUS_LABELS[status],
  })),
];

const ALLOWED_ATTACHMENT_MIMES = new Set<string>(ESS_ATTACHMENT_MIME_TYPES);

export function EssRequestPage() {
  const { isAuthenticated } = useAuth();
  const { isOffline } = useConnection();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingItem, setEditingItem] = useState<LeaveRequestItem | null>(null);
  const [cancelTarget, setCancelTarget] = useState<LeaveRequestItem | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<{
    url: string;
    title: string;
  } | null>(null);

  // Form state
  const todayIso = useMemo(() => getLocalTodayIso(), []);
  const [category, setCategory] = useState<LeaveCategory>('LEAVE');
  const [leaveTypeId, setLeaveTypeId] = useState<string>('');
  const [startDate, setStartDate] = useState<string>(todayIso);
  const [endDate, setEndDate] = useState<string>(todayIso);
  const [reason, setReason] = useState<string>('');
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const currentYear = new Date().getFullYear();

  const { data: leaveTypes = [] } = useQuery({
    queryKey: ['leave-types', 'active'],
    queryFn: () =>
      apiClient.get<LeaveType[]>('/leave-types', {
        query: { is_active: true },
      }),
    enabled: isAuthenticated,
    staleTime: 5 * 60_000,
  });

  const { data: quotas = [] } = useQuery({
    queryKey: ['leave-requests', 'quota', currentYear],
    queryFn: () =>
      apiClient.get<LeaveQuotaItem[]>('/leave-requests/quota', {
        query: { year: currentYear },
      }),
    enabled: isAuthenticated,
  });

  const { data: requests = [], isLoading } = useQuery({
    queryKey: ['leave-requests', 'list', 'mobile', statusFilter],
    queryFn: () =>
      apiClient.get<LeaveRequestItem[]>('/leave-requests', {
        query: {
          limit: 50,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
        },
      }),
    enabled: isAuthenticated,
  });

  const quotaByTypeId = useMemo(
    () => new Map(quotas.map((q) => [q.leave_type_id, q])),
    [quotas],
  );

  const primaryQuota = useMemo(
    () => quotas.find((q) => q.code === 'ANNUAL' || q.code === 'CT') ?? quotas[0] ?? null,
    [quotas],
  );

  const leaveDaysPreview = useMemo(() => {
    if (!startDate || !endDate || endDate < startDate) return null;
    return daysBetweenInclusive(startDate, endDate);
  }, [startDate, endDate]);

  const openCreateModal = () => {
    setEditingItem(null);
    setCategory('LEAVE');
    setLeaveTypeId(leaveTypes[0]?.id ?? '');
    setStartDate(todayIso);
    setEndDate(todayIso);
    setReason('');
    setAttachmentFile(null);
    setFormError(null);
    setModalMode('create');
  };

  const openEditModal = (item: LeaveRequestItem) => {
    setEditingItem(item);
    setCategory(item.category);
    setLeaveTypeId(item.leave_type_id ?? '');
    setStartDate(item.start_date);
    setEndDate(item.end_date);
    setReason(item.reason);
    setAttachmentFile(null);
    setFormError(null);
    setModalMode('edit');
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setAttachmentFile(null);
      return;
    }
    if (!ALLOWED_ATTACHMENT_MIMES.has(file.type)) {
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

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (isOffline) {
      setFormError('Pengajuan tidak dapat dikirim saat perangkat offline.');
      return;
    }

    const effectiveLeaveTypeId = category === 'LEAVE' ? leaveTypeId || leaveTypes[0]?.id || '' : '';
    const parsed = LeaveRequestFormSchema.safeParse({
      category,
      leave_type_id: effectiveLeaveTypeId,
      start_date: startDate,
      end_date: endDate,
      reason: reason.trim(),
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Periksa kembali isian formulir Anda.');
      return;
    }

    const formData = new FormData();
    if (modalMode === 'create') {
      formData.append('category', parsed.data.category);
    }
    if (parsed.data.category === 'LEAVE' && parsed.data.leave_type_id) {
      formData.append('leave_type_id', parsed.data.leave_type_id);
    }
    formData.append('start_date', parsed.data.start_date);
    formData.append('end_date', parsed.data.end_date);
    formData.append('reason', parsed.data.reason);
    if (attachmentFile) {
      formData.append('attachment', attachmentFile);
    }

    try {
      setIsSubmitting(true);
      if (modalMode === 'edit' && editingItem) {
        await apiClient.put<LeaveRequestItem>(`/leave-requests/${editingItem.id}`, formData, {
          lockKey: `leave:update:${editingItem.id}`,
          criticalOperation: 'mutation',
        });
        toast.success('Pengajuan diperbarui', 'Perubahan pengajuan berhasil disimpan.');
      } else {
        await apiClient.post<LeaveRequestItem>('/leave-requests', formData, {
          lockKey: 'leave:create',
          criticalOperation: 'mutation',
        });
        toast.success('Pengajuan terkirim', 'Pengajuan Anda sedang menunggu persetujuan HRD.');
      }
      setModalMode(null);
      setEditingItem(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['leave-requests'] }),
      ]);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Gagal mengirim pengajuan.';
      setFormError(msg);
      toast.error(modalMode === 'edit' ? 'Gagal memperbarui pengajuan' : 'Gagal mengajukan', msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    try {
      setIsCancelling(true);
      await apiClient.post(`/leave-requests/${cancelTarget.id}/cancel`, {}, {
        lockKey: `leave:cancel:${cancelTarget.id}`,
        criticalOperation: 'mutation',
      });
      toast.success('Pengajuan dibatalkan', `Pengajuan ${cancelTarget.request_number} berhasil dibatalkan.`);
      setCancelTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['leave-requests'] });
    } catch (err) {
      toast.error(
        'Gagal membatalkan',
        err instanceof ApiClientError ? err.message : 'Terjadi kesalahan saat membatalkan.',
      );
    } finally {
      setIsCancelling(false);
    }
  };

  const handleDownloadLetter = async (item: LeaveRequestItem) => {
    try {
      setDownloadingId(item.id);
      const filename = await downloadLeaveLetterPdf(item.id, item.letter_number);
      toast.success('Surat cuti diunduh', filename);
    } catch (err) {
      toast.error(
        'Gagal mengunduh surat cuti',
        err instanceof ApiClientError ? err.message : 'Surat cuti belum tersedia.',
      );
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Top Quota Banner */}
      <Card>
        <CardContent className="p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="font-body text-body-sm text-outline">Kuota Cuti {currentYear}</span>
              <p
                data-testid="mobile-ess-quota-summary"
                className="font-title text-title-md text-on-surface-card tabular-nums"
              >
                {primaryQuota
                  ? `${primaryQuota.name}: Sisa ${primaryQuota.remaining_days} Hari`
                  : 'Memuat kuota cuti...'}
              </p>
              {primaryQuota && (
                <span className="font-body text-body-sm text-outline tabular-nums">
                  Kuota {primaryQuota.annual_quota} • Terpakai {primaryQuota.used_days} • Menunggu {primaryQuota.pending_days}
                </span>
              )}
            </div>
            <Button
              variant="primary"
              size="sm"
              data-testid="mobile-ess-create-btn"
              leftIcon={<Plus className="w-4 h-4" />}
              disabled={isOffline}
              onClick={openCreateModal}
              className="shrink-0"
            >
              Ajukan Baru
            </Button>
          </div>

          {quotas.length > 1 && (
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border">
              {quotas.map((q) => (
                <div
                  key={q.leave_type_id}
                  className="rounded border border-border bg-surface px-2.5 py-1.5 flex items-center justify-between gap-2 text-body-sm"
                >
                  <span className="truncate text-on-surface-muted" title={q.name}>
                    {q.name}
                  </span>
                  <span className="font-mono text-mono-sm text-on-surface shrink-0 tabular-nums">
                    {q.remaining_days}/{q.annual_quota} hr
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Filter Tabs */}
      <div
        role="tablist"
        aria-label="Filter status pengajuan"
        className="flex items-center gap-1 overflow-x-auto bg-surface-muted p-1 rounded border border-border"
      >
        {STATUS_TABS.map((tab) => {
          const active = statusFilter === tab.key;
          return (
            <button
              key={tab.key}
              role="tab"
              aria-selected={active}
              data-testid={`mobile-ess-tab-${tab.key.toLowerCase()}`}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`py-1.5 px-3 rounded-sm font-label text-label-md whitespace-nowrap transition-colors duration-state-change ${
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
              title="Belum Ada Pengajuan Cuti / Sakit"
              description="Ajukan cuti, izin, atau sakit menggunakan tombol Ajukan Baru."
            />
          </Card>
        ) : (
          requests.map((item) => {
            const attachmentLabel = extractAttachmentName(item.attachment_url);
            const canModify = item.status === 'PENDING_HRD';
            const canDownloadLetter =
              item.category === 'LEAVE' && item.status === 'APPROVED' && Boolean(item.letter_number);

            return (
              <Card key={item.id}>
                <CardContent className="p-4 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge variant={LEAVE_CATEGORY_BADGE_VARIANT[item.category]} size="md">
                        {item.leave_type_name || LEAVE_CATEGORY_LABELS[item.category]}
                      </Badge>
                      <span className="font-mono text-mono-sm text-outline">
                        {item.request_number}
                      </span>
                    </div>
                    <Badge variant={APPROVAL_STATUS_BADGE_VARIANT[item.status]} size="md">
                      {APPROVAL_STATUS_LABELS[item.status]}
                    </Badge>
                  </div>

                  <div className="flex flex-col gap-1">
                    <p className="font-title text-title-md text-on-surface-card tabular-nums">
                      {formatDateRangeId(item.start_date, item.end_date)} ({item.total_days} Hari Kerja)
                    </p>
                    <p className="font-body text-body-sm text-on-surface-muted text-pretty">
                      {item.reason}
                    </p>
                  </div>

                  {(item.hrd_note || item.superadmin_note) && (
                    <div className="rounded bg-surface-muted px-3 py-2 flex flex-col gap-1 text-body-sm text-on-surface-muted">
                      {item.hrd_note && (
                        <p>
                          <span className="font-label text-label-sm text-on-surface">
                            Catatan HRD:{' '}
                          </span>
                          {item.hrd_note}
                        </p>
                      )}
                      {item.superadmin_note && (
                        <p>
                          <span className="font-label text-label-sm text-on-surface">
                            Catatan Super Admin:{' '}
                          </span>
                          {item.superadmin_note}
                        </p>
                      )}
                    </div>
                  )}

                  {item.letter_number && item.status === 'APPROVED' && (
                    <div className="text-body-sm text-on-surface-muted flex items-center justify-between gap-2 rounded border border-success/25 bg-success-bg/40 px-3 py-1.5">
                      <span>
                        No. Surat: <span className="font-mono text-mono-sm text-on-surface">{item.letter_number}</span>
                      </span>
                    </div>
                  )}

                  {(item.attachment_url || canModify || canDownloadLetter) && (
                    <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-border">
                      <div className="flex items-center gap-3 min-w-0">
                        {item.attachment_url && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewAttachment({
                                url: item.attachment_url!,
                                title: attachmentLabel,
                              })
                            }
                            className="inline-flex items-center gap-1.5 text-accent hover:underline font-label text-label-sm min-w-0"
                          >
                            <Paperclip className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate max-w-[160px]">{attachmentLabel}</span>
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        {canDownloadLetter && (
                          <button
                            type="button"
                            data-testid={`mobile-ess-download-${item.id}`}
                            disabled={downloadingId === item.id}
                            onClick={() => void handleDownloadLetter(item)}
                            className="inline-flex items-center gap-1 text-brand-yn-blue hover:underline font-label text-label-sm disabled:opacity-50"
                          >
                            <Download className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{downloadingId === item.id ? 'Mengunduh...' : 'Surat Cuti (PDF)'}</span>
                          </button>
                        )}
                        {canModify && (
                          <>
                            <button
                              type="button"
                              data-testid={`mobile-ess-edit-${item.id}`}
                              disabled={isOffline}
                              onClick={() => openEditModal(item)}
                              className="inline-flex items-center gap-1 text-accent hover:underline font-label text-label-sm disabled:opacity-50"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Ubah</span>
                            </button>
                            <button
                              type="button"
                              data-testid={`mobile-ess-cancel-${item.id}`}
                              disabled={isOffline}
                              onClick={() => setCancelTarget(item)}
                              className="inline-flex items-center gap-1 text-error hover:underline font-label text-label-sm disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Batalkan</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })
        )}
      </section>

      {/* Create / Edit Leave Request Modal */}
      <Modal
        open={modalMode !== null}
        onClose={() => {
          if (!isSubmitting) setModalMode(null);
        }}
        title={modalMode === 'edit' ? 'Ubah Pengajuan Cuti / Sakit' : 'Pengajuan Cuti / Sakit Baru'}
        description={
          modalMode === 'edit'
            ? 'Pengajuan hanya dapat diubah selama masih berstatus Menunggu HRD.'
            : 'Pilih kategori, rentang tanggal kerja, dan lampiran pendukung bila diperlukan.'
        }
        size="md"
        closeOnBackdrop={!isSubmitting}
      >
        <form onSubmit={(e) => void handleFormSubmit(e)} className="flex flex-col gap-4">
          <Select
            label="Kategori Pengajuan"
            required
            disabled={modalMode === 'edit'}
            value={category}
            onChange={(e) => {
              const next = e.target.value as LeaveCategory;
              setCategory(next);
              if (next === 'LEAVE' && !leaveTypeId && leaveTypes[0]) {
                setLeaveTypeId(leaveTypes[0].id);
              }
            }}
            options={LEAVE_CATEGORIES.map((cat) => ({
              value: cat,
              label: LEAVE_CATEGORY_LABELS[cat],
            }))}
          />

          {category === 'LEAVE' && (
            <Select
              label="Jenis Cuti / Izin"
              required
              value={leaveTypeId}
              onChange={(e) => setLeaveTypeId(e.target.value)}
              options={[
                { value: '', label: '— Pilih Jenis Cuti —' },
                ...leaveTypes.map((lt) => {
                  const q = quotaByTypeId.get(lt.id);
                  const quotaNote = q
                    ? `Sisa ${q.remaining_days}/${q.annual_quota} hr`
                    : `Kuota ${lt.default_annual_quota} hr/thn`;
                  return {
                    value: lt.id,
                    label: `${lt.name} (${lt.code}) • ${quotaNote}`,
                  };
                }),
              ]}
            />
          )}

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
                {leaveDaysPreview} Hari (Hari kerja dihitung otomatis)
              </span>
            </div>
          )}

          <Textarea
            label="Alasan / Keterangan"
            required
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Jelaskan keperluan cuti, izin, atau keterangan sakit (min. 5 karakter)..."
          />

          <div className="flex flex-col gap-1.5">
            <label className="font-label text-label-md text-on-surface">
              Lampiran Pendukung{' '}
              <span className="font-body text-body-sm text-outline">
                ({category === 'SICK' ? 'Surat dokter disarankan' : 'Opsional'} • PDF/JPG/PNG maks. 2 MB)
              </span>
            </label>
            <label className="flex items-center justify-between gap-3 rounded border border-dashed border-border bg-surface px-3.5 py-2.5 cursor-pointer hover:border-accent transition-colors duration-state-change">
              <div className="flex items-center gap-2 min-w-0 text-body-sm text-on-surface-muted">
                <Upload className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {attachmentFile
                    ? attachmentFile.name
                    : modalMode === 'edit' && editingItem?.attachment_url
                      ? `Biarkan (${extractAttachmentName(editingItem.attachment_url)}) atau pilih file baru`
                      : 'Pilih surat dokter / dokumen pendukung...'}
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
              onClick={() => setModalMode(null)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant="primary"
              data-testid="mobile-ess-submit-btn"
              loading={isSubmitting}
            >
              {modalMode === 'edit' ? 'Simpan Perubahan' : 'Kirim Pengajuan'}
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
        title="Batalkan Pengajuan?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={isCancelling} onClick={() => setCancelTarget(null)}>
              Tidak
            </Button>
            <Button
              variant="danger"
              data-testid="mobile-ess-confirm-cancel-btn"
              loading={isCancelling}
              onClick={() => void handleConfirmCancel()}
            >
              Ya, Batalkan
            </Button>
          </>
        }
      >
        <p className="font-body text-body-md text-on-surface-muted">
          Pengajuan{' '}
          <span className="font-label text-on-surface">
            {cancelTarget?.request_number ?? ''} ({cancelTarget ? LEAVE_CATEGORY_LABELS[cancelTarget.category] : ''})
          </span>{' '}
          yang masih menunggu akan dibatalkan dan tidak diproses admin.
        </p>
      </Modal>

      {/* Attachment Preview Modal */}
      <Modal
        open={Boolean(previewAttachment)}
        onClose={() => setPreviewAttachment(null)}
        title={previewAttachment?.title ?? 'Lampiran Pengajuan'}
        size="md"
      >
        {previewAttachment?.url && (
          <div className="flex flex-col gap-3">
            {isPdfAttachment(previewAttachment.url) ? (
              <div className="rounded border border-border bg-surface p-5 flex flex-col items-center text-center gap-3">
                <FileText className="w-10 h-10 text-accent" aria-hidden="true" />
                <p className="font-body text-body-md text-on-surface">
                  Dokumen PDF siap dibuka melalui tautan aman.
                </p>
                <a
                  href={previewAttachment.url}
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
                src={previewAttachment.url}
                alt={previewAttachment.title}
                className="w-full rounded border border-border object-contain max-h-[60vh]"
              />
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

export default EssRequestPage;
