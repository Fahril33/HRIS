import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Check, Download, ExternalLink, FileText, Paperclip, RotateCcw, X } from 'lucide-react';
import {
  APPROVAL_STATUS_LABELS,
  LEAVE_CATEGORIES,
  LEAVE_CATEGORY_LABELS,
  ReviewLeaveRequestSchema,
  RevokeLeaveRequestSchema,
  type ApprovalStatus,
  type LeaveCategory,
  type LeaveQuotaItem,
  type LeaveRequestItem,
} from '@hris/shared';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import { reloadQueryGroup } from '@/core/query/realtimeSync';
import {
  clearFormDraft,
  hasFormDraft,
  loadFormDraft,
  saveFormDraft,
} from '@/core/storage/formDraftCache';
import { cn } from '@/lib/cn';
import { toSafeExternalUrl } from '@/lib/safeUrl';
import {
  Badge,
  Button,
  Card,
  RefreshButton,
  CardContent,
  DataTable,
  Input,
  Modal,
  Select,
  Textarea,
  useToast,
} from '@/components/ui';
import { LeaveTypesTabPanel } from '@/features/admin-hr/LeaveTypesTabPanel';
import { formatDateRangeId, formatDateTimeId, getErrorMessage } from '@/features/admin-hr/formatters';
import {
  APPROVAL_STATUS_BADGE_VARIANT,
  LEAVE_CATEGORY_BADGE_VARIANT,
  downloadLeaveLetterPdf,
  extractAttachmentName,
  isPdfAttachment,
} from '@/features/ess/leaveHelpers';

type MainTab = 'requests' | 'types';
type StatusTab = ApprovalStatus | 'ALL';

export function EssApprovalsPage() {
  const { hasRole } = useAuth();
  const { regionId, activeTimezone } = useRegionFilter();
  const toast = useToast();
  const queryClient = useQueryClient();

  const isSuperAdmin = hasRole('super_admin');
  const isHrd = hasRole('branch_admin');

  const [mainTab, setMainTab] = useState<MainTab>('requests');
  const [statusTab, setStatusTab] = useState<StatusTab>(
    isSuperAdmin ? 'PENDING_SUPERADMIN' : 'PENDING_HRD',
  );
  const [categoryFilter, setCategoryFilter] = useState<LeaveCategory | ''>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  useEffect(() => {
    setPage(1);
    setDetailReq(null);
  }, [regionId]);

  // Detail & attachment preview modals
  const [detailReq, setDetailReq] = useState<LeaveRequestItem | null>(null);
  const [previewReq, setPreviewReq] = useState<LeaveRequestItem | null>(null);

  // Review modal state
  const [reviewReq, setReviewReq] = useState<LeaveRequestItem | null>(null);
  const [reviewAction, setReviewAction] = useState<'APPROVE' | 'REJECT'>('APPROVE');
  const [reviewNote, setReviewNote] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const reviewDraftKey = reviewReq ? `modal:ess-review:${reviewReq.id}:${reviewAction}` : null;
  const reviewHydratedRef = useRef<string | null>(null);

  // Revoke modal state
  const [revokeReq, setRevokeReq] = useState<LeaveRequestItem | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const revokeDraftKey = revokeReq ? `modal:ess-revoke:${revokeReq.id}` : null;
  const revokeHydratedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!reviewDraftKey || reviewHydratedRef.current !== reviewDraftKey) return;
    if (!reviewNote) {
      clearFormDraft(reviewDraftKey);
    } else {
      saveFormDraft(reviewDraftKey, { note: reviewNote });
    }
  }, [reviewDraftKey, reviewNote]);

  useEffect(() => {
    if (!revokeDraftKey || revokeHydratedRef.current !== revokeDraftKey) return;
    if (!revokeReason) {
      clearFormDraft(revokeDraftKey);
    } else {
      saveFormDraft(revokeDraftKey, { reason: revokeReason });
    }
  }, [revokeDraftKey, revokeReason]);

  // PDF download loading state
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const reviewQuotaYear = reviewReq ? Number(reviewReq.start_date.slice(0, 4)) || new Date().getFullYear() : new Date().getFullYear();
  const reviewQuotaQuery = useQuery({
    queryKey: ['leave-requests', 'quota', 'review', reviewReq?.user_id, reviewQuotaYear],
    queryFn: () =>
      apiClient.get<LeaveQuotaItem[]>('/leave-requests/quota', {
        query: { user_id: reviewReq!.user_id, year: reviewQuotaYear },
      }),
    enabled: Boolean(reviewReq && reviewReq.category === 'LEAVE'),
    staleTime: 30_000,
  });
  const matchingReviewQuota = useMemo(() => {
    if (!reviewReq?.leave_type_id || !reviewQuotaQuery.data) return null;
    return reviewQuotaQuery.data.find((q) => q.leave_type_id === reviewReq.leave_type_id) ?? null;
  }, [reviewQuotaQuery.data, reviewReq?.leave_type_id]);

  const listQuery = useQuery({
    queryKey: [
      'leave-requests',
      'list',
      'admin',
      { regionId, statusTab, categoryFilter, dateFrom, dateTo, page, pageSize },
    ],
    queryFn: () =>
      apiClient.getPaginated<LeaveRequestItem[]>('/leave-requests', {
        query: {
          satker_id: regionId ?? undefined,
          status: statusTab === 'ALL' ? undefined : statusTab,
          category: categoryFilter || undefined,
          start_date: dateFrom || undefined,
          end_date: dateTo || undefined,
          page,
          limit: pageSize,
        },
      }),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const pendingHrdCountQuery = useQuery({
    queryKey: ['leave-requests', 'count', 'PENDING_HRD', { regionId }],
    queryFn: () =>
      apiClient.getPaginated<LeaveRequestItem[]>('/leave-requests', {
        query: { satker_id: regionId ?? undefined, status: 'PENDING_HRD', page: 1, limit: 1 },
      }),
  });

  const pendingSuperAdminCountQuery = useQuery({
    queryKey: ['leave-requests', 'count', 'PENDING_SUPERADMIN', { regionId }],
    queryFn: () =>
      apiClient.getPaginated<LeaveRequestItem[]>('/leave-requests', {
        query: {
          satker_id: regionId ?? undefined,
          status: 'PENDING_SUPERADMIN',
          page: 1,
          limit: 1,
        },
      }),
  });

  const rows = listQuery.data?.data ?? [];
  const pagination = listQuery.data?.meta;
  const pendingHrdCount = pendingHrdCountQuery.data?.meta?.total;
  const pendingSuperAdminCount = pendingSuperAdminCountQuery.data?.meta?.total;

  const reviewMutation = useMutation({
    mutationFn: (payload: { id: string; action: 'APPROVE' | 'REJECT'; note?: string }) =>
      apiClient.post<LeaveRequestItem>(
        `/leave-requests/${payload.id}/review`,
        {
          action: payload.action,
          ...(payload.note ? { note: payload.note } : {}),
        },
        { criticalOperation: 'mutation' },
      ),
    onSuccess: (updated, vars) => {
      clearFormDraft(`modal:ess-review:${vars.id}:${vars.action}`);
      toast.success(
        vars.action === 'APPROVE'
          ? updated.status === 'PENDING_SUPERADMIN'
            ? 'Diteruskan ke Admin'
            : 'Pengajuan disetujui'
          : 'Pengajuan ditolak',
        `${updated.employee_name} • ${updated.request_number}`,
      );
      setReviewReq(null);
      void reloadQueryGroup(queryClient, 'ess', true);
    },
    onError: (err) => {
      toast.error('Gagal memproses persetujuan', getErrorMessage(err));
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (payload: { id: string; reason: string }) =>
      apiClient.post<LeaveRequestItem>(
        `/leave-requests/${payload.id}/revoke`,
        { reason: payload.reason },
        { criticalOperation: 'mutation' },
      ),
    onSuccess: (updated, vars) => {
      clearFormDraft(`modal:ess-revoke:${vars.id}`);
      toast.success(
        'Persetujuan dicabut',
        `${updated.employee_name} • ${updated.request_number} dibatalkan dan data absensi terkait dihapus.`,
      );
      setRevokeReq(null);
      void reloadQueryGroup(queryClient, 'ess', true);
    },
    onError: (err) => {
      toast.error('Gagal mencabut persetujuan', getErrorMessage(err));
    },
  });

  const openReviewModal = (req: LeaveRequestItem, action: 'APPROVE' | 'REJECT') => {
    const key = `modal:ess-review:${req.id}:${action}`;
    const restored = hasFormDraft(key) ? loadFormDraft(key, { note: '' }) : { note: '' };
    setReviewReq(req);
    setReviewAction(action);
    setReviewNote(restored.note);
    reviewHydratedRef.current = key;
    setReviewError(null);
  };

  const openRevokeModal = (req: LeaveRequestItem) => {
    const key = `modal:ess-revoke:${req.id}`;
    const restored = hasFormDraft(key) ? loadFormDraft(key, { reason: '' }) : { reason: '' };
    setRevokeReq(req);
    setRevokeReason(restored.reason);
    revokeHydratedRef.current = key;
    setRevokeError(null);
  };

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewReq || reviewMutation.isPending) return;

    const trimmed = reviewNote.trim();
    if (reviewAction === 'REJECT' && trimmed.length < 5) {
      setReviewError('Catatan penolakan minimal 5 karakter.');
      return;
    }

    const parsed = ReviewLeaveRequestSchema.safeParse({
      action: reviewAction,
      note: trimmed === '' ? undefined : trimmed,
    });
    if (!parsed.success) {
      setReviewError(parsed.error.issues[0]?.message ?? 'Periksa catatan persetujuan.');
      return;
    }

    setReviewError(null);
    reviewMutation.mutate({
      id: reviewReq.id,
      action: parsed.data.action,
      note: parsed.data.note,
    });
  };

  const handleRevokeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeReq || revokeMutation.isPending) return;

    const parsed = RevokeLeaveRequestSchema.safeParse({ reason: revokeReason.trim() });
    if (!parsed.success) {
      setRevokeError(parsed.error.issues[0]?.message ?? 'Alasan pencabutan minimal 5 karakter.');
      return;
    }

    setRevokeError(null);
    revokeMutation.mutate({ id: revokeReq.id, reason: parsed.data.reason });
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

  const columns = useMemo<ColumnDef<LeaveRequestItem, unknown>[]>(
    () => [
      {
        id: 'employee',
        header: 'Karyawan & No. Pengajuan',
        accessorFn: (row) => row.employee_name,
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex flex-col min-w-[175px] max-w-[230px]">
              <span className="font-label text-label-md text-on-surface-card truncate" title={item.employee_name}>
                {item.employee_name}
              </span>
              <span className="font-body text-[12px] text-outline truncate" title={item.satker_name}>
                <span className="font-mono">{item.employee_code || '—'}</span>
                {` · ${item.satker_name}`}
              </span>
              <span className="font-mono text-[11px] text-outline/80 truncate">
                {item.request_number}
              </span>
            </div>
          );
        },
      },
      {
        id: 'category',
        header: 'Kategori',
        accessorKey: 'category',
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex flex-col gap-1 items-start whitespace-nowrap">
              <Badge variant={LEAVE_CATEGORY_BADGE_VARIANT[item.category]} size="sm">
                {LEAVE_CATEGORY_LABELS[item.category]}
              </Badge>
              {item.leave_type_name && (
                <span className="font-body text-[12px] text-on-surface-muted max-w-[140px] truncate" title={item.leave_type_name}>
                  {item.leave_type_name}
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'dates',
        header: 'Tanggal & Durasi',
        accessorKey: 'start_date',
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex flex-col gap-0.5 whitespace-nowrap">
              <span className="font-body text-body-sm text-on-surface-card tabular-nums">
                {formatDateRangeId(item.start_date, item.end_date)}
              </span>
              <span className="font-body text-[12px] text-outline tabular-nums">
                {item.total_days} hari kerja
              </span>
            </div>
          );
        },
      },
      {
        id: 'reason',
        header: 'Alasan & Lampiran',
        enableSorting: false,
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex flex-col gap-1 min-w-[180px] max-w-[280px]">
              <span className="font-body text-body-sm text-on-surface-card line-clamp-2" title={item.reason}>
                {item.reason}
              </span>
              {item.attachment_url && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPreviewReq(item);
                  }}
                  className="inline-flex items-center gap-1 font-label text-label-sm text-accent hover:underline w-fit"
                >
                  <Paperclip className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate max-w-[200px]">
                    {extractAttachmentName(item.attachment_url)}
                  </span>
                </button>
              )}
              {item.hrd_note && (
                <span className="font-body text-[12px] text-outline bg-surface-muted px-2 py-0.5 rounded border border-border truncate" title={`Catatan HRD: ${item.hrd_note}`}>
                  HRD: {item.hrd_note}
                </span>
              )}
              {item.superadmin_note && (
                <span className="font-body text-[12px] text-outline bg-surface-muted px-2 py-0.5 rounded border border-border truncate" title={`Catatan Admin: ${item.superadmin_note}`}>
                  Admin: {item.superadmin_note}
                </span>
              )}
              {item.letter_number && item.status === 'APPROVED' && (
                <span className="font-mono text-[11px] text-success truncate" title={item.letter_number}>
                  Surat: {item.letter_number}
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'status',
        header: 'Status',
        accessorKey: 'status',
        cell: ({ row }) => (
          <Badge variant={APPROVAL_STATUS_BADGE_VARIANT[row.original.status]} size="sm" dot className="whitespace-nowrap">
            {APPROVAL_STATUS_LABELS[row.original.status]}
          </Badge>
        ),
      },
      {
        id: 'actions',
        header: () => <div className="text-right">Aksi</div>,
        enableSorting: false,
        cell: ({ row }) => {
          const item = row.original;
          // Wave 5A: SUPER_ADMIN can also review PENDING_HRD directly (prevents stuck Satkers without local HRD).
          const canReviewStage =
            (item.status === 'PENDING_HRD' && (isHrd || isSuperAdmin)) ||
            (item.status === 'PENDING_SUPERADMIN' && isSuperAdmin);

          if (canReviewStage) {
            return (
              <div
                className="flex items-center justify-end gap-1.5 whitespace-nowrap"
                onClick={(e) => e.stopPropagation()}
              >
                <Button
                  variant="primary"
                  size="sm"
                  data-testid={`admin-ess-approve-${item.id}`}
                  onClick={() => openReviewModal(item, 'APPROVE')}
                  leftIcon={<Check className="w-3.5 h-3.5" />}
                >
                  Setujui
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  data-testid={`admin-ess-reject-${item.id}`}
                  onClick={() => openReviewModal(item, 'REJECT')}
                  leftIcon={<X className="w-3.5 h-3.5" />}
                >
                  Tolak
                </Button>
              </div>
            );
          }

          if (item.status === 'APPROVED') {
            const hasLetter = item.category === 'LEAVE' && Boolean(item.letter_number);
            return (
              <div
                className="flex items-center justify-end gap-1.5 whitespace-nowrap"
                onClick={(e) => e.stopPropagation()}
              >
                {hasLetter && (
                  <Button
                    variant="secondary"
                    size="sm"
                    data-testid={`admin-ess-download-${item.id}`}
                    disabled={Boolean(downloadingId)}
                    loading={downloadingId === item.id}
                    onClick={() => void handleDownloadLetter(item)}
                    leftIcon={<Download className="w-3.5 h-3.5" />}
                  >
                    Surat PDF
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  data-testid={`admin-ess-revoke-${item.id}`}
                  className="text-error hover:bg-error-bg"
                  onClick={() => openRevokeModal(item)}
                  leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                >
                  Cabut
                </Button>
              </div>
            );
          }

          if (item.status === 'PENDING_HRD' || item.status === 'PENDING_SUPERADMIN') {
            return (
              <div className="text-right font-body text-body-sm text-outline">
                {item.status === 'PENDING_HRD'
                  ? 'Tahap HRD Satker'
                  : 'Tahap Admin'}
              </div>
            );
          }

          const reviewedAt = item.superadmin_reviewed_at ?? item.hrd_reviewed_at ?? item.updated_at;
          return (
            <div className="text-right font-mono text-mono-sm text-outline tabular-nums">
              {reviewedAt ? formatDateTimeId(reviewedAt, activeTimezone) : '—'}
            </div>
          );
        },
      },
    ],
    [activeTimezone, downloadingId, isHrd, isSuperAdmin],
  );

  return (
    <div className="flex flex-col gap-5">
      {/* Main Submodule Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Submenu Pengajuan ESS"
          className="inline-flex w-fit bg-surface-muted p-1 rounded border border-border gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mainTab === 'requests'}
            data-testid="admin-ess-tab-requests"
            onClick={() => setMainTab('requests')}
            className={cn(
              'px-4 py-2 rounded-sm font-label text-label-md transition-colors',
              mainTab === 'requests'
                ? 'bg-surface-card text-on-surface-card shadow-sm'
                : 'text-on-surface-muted hover:text-on-surface',
            )}
          >
            Persetujuan Cuti &amp; Sakit
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mainTab === 'types'}
            data-testid="admin-ess-tab-types"
            onClick={() => setMainTab('types')}
            className={cn(
              'px-4 py-2 rounded-sm font-label text-label-md transition-colors',
              mainTab === 'types'
                ? 'bg-surface-card text-on-surface-card shadow-sm'
                : 'text-on-surface-muted hover:text-on-surface',
            )}
          >
            Master Jenis Cuti
          </button>
        </div>
        <RefreshButton group="ess" data-testid="admin-ess-refresh-btn" />
      </div>

      {mainTab === 'types' ? (
        <LeaveTypesTabPanel />
      ) : (
        <>
          {/* Control Bar */}
          <Card>
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-4">
              <div
                role="tablist"
                aria-label="Filter status pengajuan ESS"
                className="inline-flex flex-wrap bg-surface-muted p-1 rounded border border-border gap-1"
              >
                {(
                  [
                    {
                      value: 'PENDING_HRD',
                      label:
                        pendingHrdCount !== undefined
                          ? `Menunggu HRD (${pendingHrdCount})`
                          : 'Menunggu HRD',
                    },
                    {
                      value: 'PENDING_SUPERADMIN',
                      label:
                        pendingSuperAdminCount !== undefined
                          ? `Menunggu Admin (${pendingSuperAdminCount})`
                          : 'Menunggu Admin',
                    },
                    { value: 'APPROVED', label: 'Disetujui' },
                    { value: 'REJECTED', label: 'Ditolak' },
                    { value: 'CANCELLED', label: 'Dibatalkan' },
                    { value: 'ALL', label: 'Semua' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.value}
                    type="button"
                    role="tab"
                    aria-selected={statusTab === tab.value}
                    data-testid={`admin-ess-status-${tab.value.toLowerCase()}`}
                    onClick={() => {
                      setStatusTab(tab.value);
                      setPage(1);
                    }}
                    className={cn(
                      'px-3 py-1.5 rounded-sm font-label text-label-md transition-colors',
                      statusTab === tab.value
                        ? 'bg-surface-card text-on-surface-card shadow-sm'
                        : 'text-on-surface-muted hover:text-on-surface',
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <Select
                  aria-label="Filter kategori pengajuan"
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value as LeaveCategory | '');
                    setPage(1);
                  }}
                  options={[
                    { value: '', label: 'Semua Kategori' },
                    ...LEAVE_CATEGORIES.map((cat) => ({
                      value: cat,
                      label: LEAVE_CATEGORY_LABELS[cat],
                    })),
                  ]}
                  wrapperClassName="w-44"
                />
                <Input
                  type="date"
                  aria-label="Tanggal mulai"
                  max={dateTo || undefined}
                  value={dateFrom}
                  onChange={(e) => {
                    const next = e.target.value;
                    setDateFrom(next);
                    if (dateTo && next && next > dateTo) setDateTo(next);
                    setPage(1);
                  }}
                  wrapperClassName="w-40"
                />
                <Input
                  type="date"
                  aria-label="Tanggal akhir"
                  min={dateFrom || undefined}
                  value={dateTo}
                  onChange={(e) => {
                    const next = e.target.value;
                    setDateTo(next);
                    if (dateFrom && next && next < dateFrom) setDateFrom(next);
                    setPage(1);
                  }}
                  wrapperClassName="w-40"
                />
                {(categoryFilter || dateFrom || dateTo) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setCategoryFilter('');
                      setDateFrom('');
                      setDateTo('');
                      setPage(1);
                    }}
                  >
                    Reset
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Main ESS Table */}
          <Card className="overflow-hidden">
            <DataTable
              columns={columns}
              data={rows}
              isLoading={listQuery.isLoading}
              isError={listQuery.isError}
              errorTitle="Gagal memuat pengajuan ESS"
              errorMessage={getErrorMessage(listQuery.error, 'Terjadi kesalahan saat memuat daftar pengajuan cuti/sakit.')}
              onRetry={() => void listQuery.refetch()}
              pagination={pagination}
              onPageChange={setPage}
              onRowClick={(row) => setDetailReq(row)}
              getRowId={(r) => r.id}
              emptyTitle="Tidak ada pengajuan ESS"
              emptyDescription="Belum ada pengajuan cuti atau sakit untuk filter status dan Satker saat ini."
            />
          </Card>
        </>
      )}

      {/* ESS Request Detail Modal */}
      <Modal
        open={Boolean(detailReq)}
        onClose={() => setDetailReq(null)}
        title={detailReq ? `Detail Pengajuan — ${detailReq.request_number}` : 'Detail Pengajuan ESS'}
        description={detailReq ? `${detailReq.employee_name} · ${detailReq.satker_name}` : undefined}
        size="md"
        footer={
          detailReq && (
            <div className="w-full flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {detailReq.attachment_url && (
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<Paperclip className="w-3.5 h-3.5" />}
                    onClick={() => {
                      const target = detailReq;
                      setDetailReq(null);
                      setPreviewReq(target);
                    }}
                  >
                    Lihat Lampiran
                  </Button>
                )}
                {detailReq.status === 'APPROVED' &&
                  detailReq.category === 'LEAVE' &&
                  Boolean(detailReq.letter_number) && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={Boolean(downloadingId)}
                      loading={downloadingId === detailReq.id}
                      leftIcon={<Download className="w-3.5 h-3.5" />}
                      onClick={() => void handleDownloadLetter(detailReq)}
                    >
                      Surat PDF
                    </Button>
                  )}
              </div>
              <div className="flex items-center gap-2">
                {((detailReq.status === 'PENDING_HRD' && (isHrd || isSuperAdmin)) ||
                  (detailReq.status === 'PENDING_SUPERADMIN' && isSuperAdmin)) && (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<X className="w-3.5 h-3.5" />}
                      onClick={() => {
                        const target = detailReq;
                        setDetailReq(null);
                        openReviewModal(target, 'REJECT');
                      }}
                    >
                      Tolak
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<Check className="w-3.5 h-3.5" />}
                      onClick={() => {
                        const target = detailReq;
                        setDetailReq(null);
                        openReviewModal(target, 'APPROVE');
                      }}
                    >
                      Setujui
                    </Button>
                  </>
                )}
                <Button variant="secondary" size="sm" onClick={() => setDetailReq(null)}>
                  Tutup
                </Button>
              </div>
            </div>
          )
        }
      >
        {detailReq && (
          <div className="flex flex-col gap-4" data-testid="admin-ess-detail-modal">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant={detailReq.category === 'SICK' ? 'warning' : 'accent'}>
                  {LEAVE_CATEGORY_LABELS[detailReq.category]}
                </Badge>
                {detailReq.leave_type_name && (
                  <Badge variant="muted">{detailReq.leave_type_name}</Badge>
                )}
              </div>
              <Badge variant={APPROVAL_STATUS_BADGE_VARIANT[detailReq.status]} dot>
                {APPROVAL_STATUS_LABELS[detailReq.status]}
              </Badge>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-md border border-border bg-surface p-3.5 text-body-sm">
              <div>
                <dt className="text-outline text-[12px]">Karyawan</dt>
                <dd className="font-label text-on-surface-card mt-0.5">{detailReq.employee_name}</dd>
                <dd className="font-mono text-[11px] text-outline">{detailReq.employee_code || '—'}</dd>
              </div>
              <div>
                <dt className="text-outline text-[12px]">Satker / Wilayah</dt>
                <dd className="font-label text-on-surface-card mt-0.5">{detailReq.satker_name}</dd>
              </div>
              <div>
                <dt className="text-outline text-[12px]">Periode &amp; Durasi</dt>
                <dd className="font-label text-on-surface-card tabular-nums mt-0.5">
                  {formatDateRangeId(detailReq.start_date, detailReq.end_date)} ({detailReq.total_days} hari)
                </dd>
              </div>
              <div>
                <dt className="text-outline text-[12px]">Diajukan Pada</dt>
                <dd className="font-mono text-[12px] text-on-surface-card tabular-nums mt-0.5">
                  {formatDateTimeId(detailReq.created_at, activeTimezone)}
                </dd>
              </div>
              {detailReq.letter_number && (
                <div className="sm:col-span-2">
                  <dt className="text-outline text-[12px]">Nomor Surat</dt>
                  <dd className="font-mono text-[12px] text-success mt-0.5">
                    {detailReq.letter_number}
                  </dd>
                </div>
              )}
            </dl>

            <div className="flex flex-col gap-1.5">
              <span className="font-label text-label-sm text-outline">Alasan / Keterangan</span>
              <div className="rounded-md border border-border bg-surface-card p-3 font-body text-body-sm text-on-surface whitespace-pre-wrap leading-relaxed">
                {detailReq.reason || '—'}
              </div>
            </div>

            {(detailReq.hrd_note || detailReq.superadmin_note) && (
              <div className="flex flex-col gap-2">
                <span className="font-label text-label-sm text-outline">Catatan Persetujuan</span>
                {detailReq.hrd_note && (
                  <div className="rounded-md border border-border bg-surface p-2.5 text-body-sm">
                    <span className="font-label text-on-surface">Catatan HRD: </span>
                    <span className="text-on-surface-muted">{detailReq.hrd_note}</span>
                  </div>
                )}
                {detailReq.superadmin_note && (
                  <div className="rounded-md border border-border bg-surface p-2.5 text-body-sm">
                    <span className="font-label text-on-surface">Catatan Admin: </span>
                    <span className="text-on-surface-muted">{detailReq.superadmin_note}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Attachment Preview Modal */}
      <Modal
        open={Boolean(previewReq)}
        onClose={() => setPreviewReq(null)}
        title={previewReq ? `Lampiran — ${previewReq.employee_name}` : 'Pratinjau Lampiran'}
        description={
          previewReq?.attachment_url ? extractAttachmentName(previewReq.attachment_url) : undefined
        }
        size="lg"
        footer={
          <>
            {toSafeExternalUrl(previewReq?.attachment_url) && (
              <a
                href={toSafeExternalUrl(previewReq?.attachment_url) ?? '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-border bg-surface-card font-label text-label-md text-on-surface hover:bg-surface-muted"
              >
                <ExternalLink className="w-4 h-4 text-accent" aria-hidden="true" />
                <span>Buka di Tab Baru</span>
              </a>
            )}
            <Button variant="secondary" onClick={() => setPreviewReq(null)}>
              Tutup
            </Button>
          </>
        }
      >
        {toSafeExternalUrl(previewReq?.attachment_url) &&
          (isPdfAttachment(previewReq!.attachment_url!) ? (
            <div className="min-h-[240px] flex flex-col items-center justify-center gap-3 text-center">
              <FileText className="w-10 h-10 text-accent" aria-hidden="true" />
              <p className="font-body text-body-md text-on-surface">
                Berkas PDF siap dibuka di tab baru browser Anda.
              </p>
            </div>
          ) : (
            <img
              src={toSafeExternalUrl(previewReq!.attachment_url!) ?? undefined}
              alt={`Lampiran ${previewReq!.employee_name}`}
              className="w-full rounded border border-border object-contain max-h-[65vh]"
            />
          ))}
      </Modal>

      {/* Approve / Reject Modal */}
      <Modal
        open={Boolean(reviewReq)}
        onClose={() => !reviewMutation.isPending && setReviewReq(null)}
        title={
          reviewAction === 'APPROVE'
            ? isHrd && reviewReq?.category === 'LEAVE'
              ? 'Setujui Tahap HRD & Teruskan'
              : 'Setujui Pengajuan'
            : 'Tolak Pengajuan'
        }
        description={
          reviewReq
            ? `${reviewReq.employee_name} • ${reviewReq.request_number} (${formatDateRangeId(reviewReq.start_date, reviewReq.end_date)})`
            : undefined
        }
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={reviewMutation.isPending}
              onClick={() => setReviewReq(null)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="ess-review-form"
              variant={reviewAction === 'APPROVE' ? 'primary' : 'danger'}
              data-testid="modal-ess-review-submit-btn"
              loading={reviewMutation.isPending}
              leftIcon={
                reviewAction === 'APPROVE' ? (
                  <Check className="w-4 h-4" />
                ) : (
                  <X className="w-4 h-4" />
                )
              }
            >
              {reviewAction === 'APPROVE' ? 'Konfirmasi Setujui' : 'Konfirmasi Tolak'}
            </Button>
          </>
        }
      >
        {reviewReq && (
          <form id="ess-review-form" noValidate onSubmit={handleReviewSubmit} className="flex flex-col gap-4">
            <div className="p-3.5 rounded-md bg-surface-muted border border-border flex flex-col gap-1.5 text-body-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-outline">Kategori</span>
                <Badge variant={LEAVE_CATEGORY_BADGE_VARIANT[reviewReq.category]}>
                  {reviewReq.leave_type_name || LEAVE_CATEGORY_LABELS[reviewReq.category]}
                </Badge>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-outline">Rentang Tanggal Kerja</span>
                <span className="font-label text-on-surface tabular-nums">
                  {formatDateRangeId(reviewReq.start_date, reviewReq.end_date)} ({reviewReq.total_days} hr)
                </span>
              </div>
              {reviewReq.category === 'LEAVE' && matchingReviewQuota && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-outline">Sisa Kuota ({reviewQuotaYear})</span>
                  <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                    Sisa {matchingReviewQuota.remaining_days} / {matchingReviewQuota.annual_quota} hr (Terpakai {matchingReviewQuota.used_days}, Pending {matchingReviewQuota.pending_days})
                  </span>
                </div>
              )}
              <div className="pt-1 border-t border-border">
                <span className="text-outline block mb-0.5">Alasan Karyawan:</span>
                <p className="text-on-surface">{reviewReq.reason}</p>
              </div>
              {reviewReq.hrd_note && (
                <div className="pt-1 border-t border-border">
                  <span className="text-outline block mb-0.5">Catatan HRD:</span>
                  <p className="text-on-surface">{reviewReq.hrd_note}</p>
                </div>
              )}
            </div>

            <Textarea
              label={
                reviewAction === 'REJECT'
                  ? 'Catatan Penolakan (Wajib min. 5 karakter)'
                  : 'Catatan Persetujuan (Opsional)'
              }
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder={
                reviewAction === 'REJECT'
                  ? 'Jelaskan alasan penolakan agar karyawan mengetahui tindak lanjutnya...'
                  : 'Tambahkan catatan bila diperlukan...'
              }
              rows={3}
              maxLength={500}
              required={reviewAction === 'REJECT'}
              error={reviewError ?? undefined}
            />
          </form>
        )}
      </Modal>

      {/* Revoke Approved Leave Confirmation Modal */}
      <Modal
        open={Boolean(revokeReq)}
        onClose={() => !revokeMutation.isPending && setRevokeReq(null)}
        title="Cabut Persetujuan Pengajuan?"
        description={
          revokeReq
            ? `${revokeReq.employee_name} • ${revokeReq.request_number} (${formatDateRangeId(revokeReq.start_date, revokeReq.end_date)})`
            : undefined
        }
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={revokeMutation.isPending}
              onClick={() => setRevokeReq(null)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="ess-revoke-form"
              variant="danger"
              data-testid="modal-ess-revoke-submit-btn"
              loading={revokeMutation.isPending}
              leftIcon={<RotateCcw className="w-4 h-4" />}
            >
              Ya, Cabut Persetujuan
            </Button>
          </>
        }
      >
        <form id="ess-revoke-form" noValidate onSubmit={handleRevokeSubmit} className="flex flex-col gap-4">
          <p className="font-body text-body-sm text-on-surface-muted">
            Mencabut pengajuan yang sudah disetujui akan mengubah status menjadi Dibatalkan, menghapus nomor surat cuti, dan menghapus baris absensi otomatis terkait pada tanggal tersebut secara atomik.
          </p>
          <Textarea
            label="Alasan Pencabutan (Wajib min. 5 karakter)"
            required
            rows={3}
            maxLength={500}
            value={revokeReason}
            onChange={(e) => setRevokeReason(e.target.value)}
            placeholder="Contoh: Karyawan membatalkan perjalanan dinas / jadwal kerja berubah."
            error={revokeError ?? undefined}
          />
        </form>
      </Modal>
    </div>
  );
}

export default EssApprovalsPage;
