import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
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
  LEAVE_CATEGORIES,
  LEAVE_CATEGORY_LABELS,
  LeaveRequestFormSchema,
  daysBetweenInclusive,
  type ApprovalStatus,
  type LeaveCategory,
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
  QueryErrorState,
  Select,
  Textarea,
  useToast,
} from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useConnection } from '@/core/connection/ConnectionProvider';
import {
  clearFormDraft,
  hasFormDraft,
  loadFormDraft,
  saveFormDraft,
} from '@/core/storage/formDraftCache';
import { toSafeExternalUrl } from '@/lib/safeUrl';
import { getLocalTodayIso } from '@/features/admin-ops/format';
import { getErrorMessage } from '@/features/admin-hr/formatters';
import { compressImageFile, formatFileSize } from '@/features/mobile/imageCompression';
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

export function EssRequestPage() {
  const { isAuthenticated } = useAuth();
  const { isOffline } = useConnection();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingItem, setEditingItem] = useState<LeaveRequestItem | null>(null);
  const [cancelTarget, setCancelTarget] = useState<LeaveRequestItem | null>(null);
  const [followUpTarget, setFollowUpTarget] = useState<LeaveRequestItem | null>(null);
  const [followUpFile, setFollowUpFile] = useState<File | null>(null);
  const [followUpReason, setFollowUpReason] = useState('');
  const [submittingFollowUp, setSubmittingFollowUp] = useState(false);
  const [followUpError, setFollowUpError] = useState<string | null>(null);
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
  const [isCompressingAttachment, setIsCompressingAttachment] = useState(false);
  const submittingRef = useRef(false);
  const cancellingRef = useRef(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const { data: leaveTypes = [] } = useQuery({
    queryKey: ['leave-types', 'active'],
    queryFn: () =>
      apiClient.get<LeaveType[]>('/leave-types', {
        query: { is_active: true },
      }),
    enabled: isAuthenticated,
    staleTime: 5 * 60_000,
  });

  const {
    data: requests = [],
    isLoading,
    isError: isErrorRequests,
    error: requestsError,
    refetch: refetchRequests,
    isFetching: fetchingRequests,
  } = useQuery({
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

  const leaveDaysPreview = useMemo(() => {
    if (!startDate || !endDate || endDate < startDate) return null;
    return daysBetweenInclusive(startDate, endDate);
  }, [startDate, endDate]);

  const essDraftKey =
    modalMode === 'edit' && editingItem
      ? `modal:ess-request:edit:${editingItem.id}`
      : modalMode === 'create'
        ? 'modal:ess-request:create'
        : null;
  const essHydratedRef = useRef<string | null>(null);
  const essBaselineRef = useRef<string>('');

  useEffect(() => {
    if (!essDraftKey || essHydratedRef.current !== essDraftKey) return;
    const draft = { category, leaveTypeId, startDate, endDate, reason };
    if (JSON.stringify(draft) === essBaselineRef.current) {
      clearFormDraft(essDraftKey);
    } else {
      saveFormDraft(essDraftKey, draft);
    }
  }, [essDraftKey, category, leaveTypeId, startDate, endDate, reason]);

  const openCreateModal = () => {
    const key = 'modal:ess-request:create';
    const base = {
      category: 'LEAVE' as LeaveCategory,
      leaveTypeId: leaveTypes[0]?.id ?? '',
      startDate: todayIso,
      endDate: todayIso,
      reason: '',
    };
    const restored = hasFormDraft(key) ? loadFormDraft(key, base) : base;
    essBaselineRef.current = JSON.stringify(base);
    setEditingItem(null);
    setCategory(restored.category);
    setLeaveTypeId(restored.leaveTypeId);
    setStartDate(restored.startDate);
    setEndDate(restored.endDate);
    setReason(restored.reason);
    setAttachmentFile(null);
    setFormError(null);
    essHydratedRef.current = key;
    setModalMode('create');
  };

  const openEditModal = (item: LeaveRequestItem) => {
    const key = `modal:ess-request:edit:${item.id}`;
    const base = {
      category: item.category,
      leaveTypeId: item.leave_type_id ?? '',
      startDate: item.start_date,
      endDate: item.end_date,
      reason: item.reason,
    };
    const restored = hasFormDraft(key) ? loadFormDraft(key, base) : base;
    essBaselineRef.current = JSON.stringify(base);
    setEditingItem(item);
    setCategory(item.category);
    setLeaveTypeId(restored.leaveTypeId);
    setStartDate(restored.startDate);
    setEndDate(restored.endDate);
    setReason(restored.reason);
    setAttachmentFile(null);
    setFormError(null);
    essHydratedRef.current = key;
    setModalMode('edit');
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0] ?? null;
    if (!file) {
      setAttachmentFile(null);
      return;
    }
    setIsCompressingAttachment(true);
    try {
      const result = await compressImageFile(file, {
        allowPdf: true,
        maxBytes: Math.floor(1.5 * 1024 * 1024),
        maxPdfBytes: ESS_ATTACHMENT_MAX_BYTES,
        maxDimension: 1600,
      });
      setAttachmentFile(result.file);
      if (result.wasCompressed) {
        toast.info(
          'Foto lampiran dikompresi',
          `${formatFileSize(result.originalSize)} → ${formatFileSize(result.compressedSize)}`,
        );
      }
    } catch (err) {
      setAttachmentFile(null);
      toast.error(
        'Lampiran tidak valid',
        err instanceof Error ? err.message : 'Lampiran harus berupa gambar (JPG/PNG/WebP/HEIC) atau PDF maks 2 MB.',
      );
    } finally {
      setIsCompressingAttachment(false);
      inputEl.value = '';
    }
  };

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || isSubmitting || isCompressingAttachment) return;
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

    submittingRef.current = true;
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
      if (essDraftKey) clearFormDraft(essDraftKey);
      setModalMode(null);
      setEditingItem(null);
      void queryClient.invalidateQueries({ queryKey: ['leave-requests'] });
    } catch (err) {
      const msg = getErrorMessage(err, 'Gagal mengirim pengajuan.');
      setFormError(msg);
      toast.error(modalMode === 'edit' ? 'Gagal memperbarui pengajuan' : 'Gagal mengajukan', msg);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget || cancellingRef.current || isCancelling) return;
    cancellingRef.current = true;
    try {
      setIsCancelling(true);
      await apiClient.post(`/leave-requests/${cancelTarget.id}/cancel`, {}, {
        lockKey: `leave:cancel:${cancelTarget.id}`,
        criticalOperation: 'mutation',
      });
      toast.success('Pengajuan dibatalkan', `Pengajuan ${cancelTarget.request_number} berhasil dibatalkan.`);
      setCancelTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['leave-requests'] });
    } catch (err) {
      toast.error(
        'Gagal membatalkan',
        err instanceof ApiClientError ? err.message : 'Terjadi kesalahan saat membatalkan.',
      );
    } finally {
      cancellingRef.current = false;
      setIsCancelling(false);
    }
  };

  const handleDownloadLetter = async (item: LeaveRequestItem) => {
    if (downloadingId) return;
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
    <div className="flex flex-col gap-4 md:gap-5">
      {/* Top ESS Header Surface (leave quota counts intentionally hidden from employee view) */}
      <section
        aria-label="Pengajuan cuti, izin, dan sakit"
        className="rounded-md bg-surface-card border border-border border-t-2 border-t-brand-yn-blue p-4 md:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
      >
        <div className="flex flex-col gap-0.5 min-w-0">
          <h1
            data-testid="mobile-ess-header"
            className="font-title text-title-lg text-on-surface-card"
          >
            Pengajuan Cuti, Izin &amp; Sakit
          </h1>
          <p className="font-body text-body-sm text-outline">
            Ajukan permohonan baru atau pantau status persetujuan pengajuan Anda.
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          data-testid="mobile-ess-create-btn"
          leftIcon={<Plus className="w-4 h-4" />}
          disabled={isOffline}
          onClick={openCreateModal}
          className="w-full sm:w-auto shrink-0 justify-center"
        >
          Ajukan Baru
        </Button>
      </section>

      {/* Filter Toolbar: Select on Mobile, Segmented Tabs on Tablet/Desktop (flat, directly above list) */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        {/* Mobile dropdown (< md) */}
        <div className="md:hidden w-full">
          <Select
            label="Filter Status Pengajuan"
            aria-label="Filter status pengajuan"
            data-testid="mobile-ess-status-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            options={STATUS_TABS.map((tab) => ({
              value: tab.key,
              label: tab.label,
            }))}
          />
        </div>

        {/* Tablet/Desktop segmented tabs (>= md) */}
        <div
          role="tablist"
          aria-label="Filter status pengajuan"
          className="hidden md:flex items-center gap-1 overflow-x-auto bg-surface-muted p-1 rounded border border-border"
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
                className={`py-1.5 px-3 rounded-sm font-label text-label-sm whitespace-nowrap transition-colors duration-150 ${
                  active
                    ? 'bg-surface-card text-on-surface-card'
                    : 'text-on-surface-muted hover:text-on-surface'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <span className="font-body text-body-sm text-outline tabular-nums shrink-0">
          {requests.length} pengajuan
        </span>
      </div>

      {/* Request Cards */}
      <section aria-label="Daftar Pengajuan ESS">
        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="h-36 rounded-md border border-border bg-surface-card animate-pulse"
              />
            ))}
          </div>
        ) : isErrorRequests ? (
          <Card>
            <QueryErrorState
              title="Gagal memuat pengajuan ESS"
              message={getErrorMessage(requestsError, 'Terjadi gangguan saat memuat riwayat pengajuan cuti/sakit.')}
              onRetry={() => void refetchRequests()}
              isRetrying={fetchingRequests}
            />
          </Card>
        ) : requests.length === 0 ? (
          <Card>
            <EmptyState
              icon={<FileText className="w-5 h-5" />}
              title="Belum Ada Pengajuan Cuti / Sakit"
              description="Ajukan cuti, izin, atau sakit menggunakan tombol Ajukan Baru di atas."
            />
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-stretch">
            {requests.map((item) => {
              const attachmentLabel = extractAttachmentName(item.attachment_url);
              const canModify = item.status === 'PENDING_HRD';
              const canDownloadLetter =
                item.category === 'LEAVE' && item.status === 'APPROVED' && Boolean(item.letter_number);
              const canFollowUpSick =
                typeof item.can_complete_attachment_today === 'boolean'
                  ? item.can_complete_attachment_today
                  : !item.attachment_url &&
                    item.category === 'SICK' &&
                    item.created_at.slice(0, 10) === todayIso &&
                    item.status !== 'REJECTED' &&
                    item.status !== 'CANCELLED';

              return (
                <Card key={item.id} className="h-full">
                  <CardContent className="p-4 h-full flex flex-col justify-between gap-3">
                    <div className="flex flex-col gap-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap min-w-0">
                          <Badge variant={LEAVE_CATEGORY_BADGE_VARIANT[item.category]} size="sm">
                            {item.leave_type_name || LEAVE_CATEGORY_LABELS[item.category]}
                          </Badge>
                          <span className="font-mono text-mono-sm text-outline truncate">
                            {item.request_number}
                          </span>
                        </div>
                        <Badge variant={APPROVAL_STATUS_BADGE_VARIANT[item.status]} size="sm" className="shrink-0">
                          {APPROVAL_STATUS_LABELS[item.status]}
                        </Badge>
                      </div>

                      <div className="flex flex-col gap-1">
                        <div className="flex items-baseline justify-between gap-2 flex-wrap">
                          <p className="font-title text-title-sm text-on-surface-card tabular-nums">
                            {formatDateRangeId(item.start_date, item.end_date)}
                          </p>
                          <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums shrink-0">
                            {item.total_days} Hari Kerja
                          </span>
                        </div>
                        <p className="font-body text-body-sm text-on-surface-muted text-pretty">
                          {item.reason}
                        </p>
                      </div>

                      {(item.hrd_note || item.superadmin_note) && (
                        <div className="rounded bg-surface px-3 py-2 flex flex-col gap-1 text-body-sm text-on-surface-muted">
                          {item.hrd_note && (
                            <p>
                              <span className="font-label text-on-surface">
                                Catatan HRD:{' '}
                              </span>
                              {item.hrd_note}
                            </p>
                          )}
                          {item.superadmin_note && (
                            <p>
                              <span className="font-label text-on-surface">
                                Catatan Admin:{' '}
                              </span>
                              {item.superadmin_note}
                            </p>
                          )}
                        </div>
                      )}

                      {item.letter_number && item.status === 'APPROVED' && (
                        <p className="text-body-sm text-on-success-bg">
                          No. Surat:{' '}
                          <span className="font-mono text-mono-sm text-on-surface font-medium">
                            {item.letter_number}
                          </span>
                        </p>
                      )}
                    </div>

                    {(item.attachment_url || canModify || canDownloadLetter || canFollowUpSick) && (
                      <div className="flex items-center justify-between gap-2 flex-wrap pt-2.5 border-t border-border">
                        <div className="flex items-center gap-3 min-w-0 flex-wrap">
                          {item.attachment_url ? (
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
                          ) : canFollowUpSick ? (
                            <Badge variant="warning" size="sm">
                              Surat sakit menyusul — lengkapi hari ini
                            </Badge>
                          ) : null}
                        </div>

                        <div className="flex items-center gap-3 shrink-0 ml-auto">
                          {canFollowUpSick && (
                            <button
                              type="button"
                              data-testid={`mobile-ess-followup-${item.id}`}
                              disabled={isOffline}
                              onClick={() => {
                                setFollowUpTarget(item);
                                setFollowUpFile(null);
                                setFollowUpReason(item.reason ?? '');
                                setFollowUpError(null);
                              }}
                              className="inline-flex items-center gap-1 text-accent hover:underline font-label text-label-sm disabled:opacity-50"
                            >
                              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Lengkapi Surat Sakit</span>
                            </button>
                          )}
                          {canDownloadLetter && (
                            <button
                              type="button"
                              data-testid={`mobile-ess-download-${item.id}`}
                              disabled={Boolean(downloadingId)}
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
            })}
          </div>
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
            : 'Pilih kategori, rentang tanggal kerja, dan lampiran pendukung bila diperlukan. Pengajuan akan terkunci setelah mulai diproses HRD.'
        }
        size="md"
        preventClose={isSubmitting || isCompressingAttachment}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={isSubmitting || isCompressingAttachment}
              onClick={() => setModalMode(null)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="mobile-ess-request-form"
              variant="primary"
              data-testid="mobile-ess-submit-btn"
              disabled={isCompressingAttachment}
              loading={isSubmitting || isCompressingAttachment}
            >
              {isCompressingAttachment
                ? 'Memproses Lampiran...'
                : modalMode === 'edit'
                  ? 'Simpan Perubahan'
                  : 'Kirim Pengajuan'}
            </Button>
          </>
        }
      >
        <form
          id="mobile-ess-request-form"
          noValidate
          onSubmit={(e) => void handleFormSubmit(e)}
          className="flex flex-col gap-4"
        >
          <Select
            label="Kategori Pengajuan"
            required
            disabled={modalMode === 'edit'}
            hint={
              modalMode === 'edit'
                ? 'Kategori tidak dapat diubah saat mengedit. Batalkan lalu buat pengajuan baru untuk mengganti kategori.'
                : undefined
            }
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
              hint={
                leaveTypes.length === 0
                  ? 'Belum ada jenis cuti aktif yang tersedia. Hubungi HRD bila Anda memerlukan jenis cuti baru.'
                  : undefined
              }
              options={[
                {
                  value: '',
                  label:
                    leaveTypes.length === 0
                      ? '— Belum ada jenis cuti aktif —'
                      : '— Pilih Jenis Cuti —',
                },
                ...leaveTypes.map((lt) => ({
                  value: lt.id,
                  label: `${lt.name} (${lt.code})`,
                })),
              ]}
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
            minLength={5}
            maxLength={500}
            hint="Minimal 5 karakter, maksimal 500 karakter."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Jelaskan keperluan cuti, izin, atau keterangan sakit (min. 5 karakter)..."
          />

          <div className="flex flex-col gap-1.5">
            <label className="font-label text-label-md text-on-surface">
              Lampiran Pendukung{' '}
              <span className="font-body text-body-sm text-outline">
                ({category === 'SICK' ? 'Opsional di awal — boleh menyusul hari ini' : 'Opsional'} • PDF/JPG/PNG maks. 2 MB)
              </span>
            </label>
            {category === 'SICK' && (
              <p className="rounded border border-info/30 bg-info-bg px-3 py-2 text-[12px] font-body text-on-info-bg">
                Surat dokter belum wajib dilampirkan saat pengajuan awal. Anda dapat melengkapi atau memperbarui lampiran sakit maksimal pada hari kalender yang sama.
              </p>
            )}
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
                accept=".pdf,image/*,.heic,.heif"
                onChange={(e) => void handleFileChange(e)}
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
        </form>
      </Modal>

      {/* Same-Day Sick Note Follow-up Modal (Wave 7C: POST /leave-requests/{id}/attachment) */}
      <Modal
        open={Boolean(followUpTarget)}
        onClose={() => {
          if (!submittingFollowUp) setFollowUpTarget(null);
        }}
        preventClose={submittingFollowUp}
        title="Lengkapi Surat Sakit"
        description="Unggah surat dokter / lampiran pendukung (JPEG/PNG/PDF maks. 2 MB). Hanya tersedia pada hari kalender yang sama."
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={submittingFollowUp}
              onClick={() => setFollowUpTarget(null)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="mobile-ess-followup-form"
              variant="primary"
              loading={submittingFollowUp}
            >
              Unggah Surat Sakit
            </Button>
          </>
        }
      >
        <form
          id="mobile-ess-followup-form"
          noValidate
          className="flex flex-col gap-3.5"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!followUpTarget || submittingFollowUp) return;
            if (!followUpFile) {
              setFollowUpError('Pilih file surat sakit terlebih dahulu (JPEG/PNG/PDF maks. 2 MB).');
              return;
            }
            setFollowUpError(null);
            setSubmittingFollowUp(true);
            try {
              const fd = new FormData();
              fd.append('attachment', followUpFile);
              if (followUpReason.trim().length >= 5) {
                fd.append('reason', followUpReason.trim());
              }
              await apiClient.post(`/leave-requests/${followUpTarget.id}/attachment`, fd, {
                criticalOperation: 'mutation',
              });
              toast.success('Surat sakit berhasil dilengkapi');
              setFollowUpTarget(null);
              void queryClient.invalidateQueries({ queryKey: ['leave-requests'] });
            } catch (err) {
              const msg = getErrorMessage(err, 'Gagal mengunggah surat sakit.');
              setFollowUpError(msg);
              toast.error('Gagal mengunggah', msg);
            } finally {
              setSubmittingFollowUp(false);
            }
          }}
        >
          <div className="flex flex-col gap-1.5">
            <label className="font-label text-label-md text-on-surface">
              File Surat Dokter <span className="text-error">*</span>
            </label>
            <label className="flex items-center justify-between gap-2 rounded border border-dashed border-border bg-surface px-3 py-2.5 cursor-pointer hover:border-accent">
              <span className="text-body-sm text-on-surface-muted truncate">
                {followUpFile ? followUpFile.name : 'Pilih file PDF / JPG / PNG...'}
              </span>
              <input
                type="file"
                accept=".pdf,image/*,.heic,.heif"
                onChange={(e) => {
                  const rawFile = e.target.files?.[0] ?? null;
                  e.target.value = '';
                  if (!rawFile) return;
                  if (rawFile.size === 0) {
                    setFollowUpError('File kosong tidak dapat diunggah.');
                    return;
                  }
                  const lowerType = rawFile.type.toLowerCase();
                  if (lowerType === 'image/svg+xml' || rawFile.name.toLowerCase().endsWith('.svg')) {
                    setFollowUpError('Format SVG tidak diizinkan. Gunakan PDF, JPG, PNG, atau WebP.');
                    return;
                  }
                  void (async () => {
                    try {
                      setFollowUpError(null);
                      const compressed = await compressImageFile(rawFile, {
                        allowPdf: true,
                        maxBytes: Math.floor(1.5 * 1024 * 1024),
                        maxPdfBytes: ESS_ATTACHMENT_MAX_BYTES,
                        maxDimension: 1600,
                      });
                      setFollowUpFile(compressed.file);
                    } catch (err) {
                      setFollowUpFile(null);
                      setFollowUpError(
                        err instanceof Error
                          ? err.message
                          : 'File tidak didukung. Gunakan PDF/JPG/PNG maks. 2 MB.',
                      );
                    }
                  })();
                }}
                className="sr-only"
              />
            </label>
          </div>
          <Textarea
            label="Perbarui Keterangan (Opsional)"
            rows={2}
            maxLength={500}
            value={followUpReason}
            onChange={(e) => setFollowUpReason(e.target.value)}
            placeholder="Tambahkan detail keluhan / diagnosis bila perlu..."
          />
          {followUpError && (
            <div className="rounded bg-error-bg border border-error/30 px-3 py-2 text-body-sm text-on-error-bg">
              {followUpError}
            </div>
          )}
        </form>
      </Modal>

      {/* Cancel Confirmation Modal */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => {
          if (!isCancelling) setCancelTarget(null);
        }}
        preventClose={isCancelling}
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
        {toSafeExternalUrl(previewAttachment?.url) && (
          <div className="flex flex-col gap-3">
            {isPdfAttachment(previewAttachment!.url) ? (
              <div className="rounded border border-border bg-surface p-5 flex flex-col items-center text-center gap-3">
                <FileText className="w-10 h-10 text-accent" aria-hidden="true" />
                <p className="font-body text-body-md text-on-surface">
                  Dokumen PDF siap dibuka melalui tautan aman.
                </p>
                <a
                  href={toSafeExternalUrl(previewAttachment!.url) ?? '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-label text-label-md text-accent hover:underline"
                >
                  <span>Buka Dokumen PDF</span>
                  <ExternalLink className="w-4 h-4" aria-hidden="true" />
                </a>
              </div>
            ) : (
              <img
                src={toSafeExternalUrl(previewAttachment!.url) ?? undefined}
                alt={previewAttachment!.title}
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
