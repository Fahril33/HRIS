import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Check,
  Clock,
  Paperclip,
  X,
} from 'lucide-react';
import {
  ESS_STATUS_LABELS,
  ESS_TYPES,
  ESS_TYPE_LABELS,
  EssReviewSchema,
  type EssStatus,
  type EssType,
} from '@hris/shared';
import { cn } from '@/lib/cn';
import { formatPositionLabel } from '@/features/admin-ops/format';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import { apiClient } from '@/core/connection/apiClient';
import {
  Badge,
  Button,
  Card,
  CardContent,
  DataTable,
  Input,
  Modal,
  Select,
  Textarea,
  useToast,
} from '@/components/ui';
import {
  formatDateRangeId,
  formatDateTimeId,
  getErrorMessage,
  getFileNameFromPath,
} from '@/features/admin-hr/formatters';
import { SignedFilePreviewModal } from '@/features/admin-hr/SignedFilePreviewModal';
import type { EssRequestWithEmployee } from '@/features/admin-hr/types';

type StatusTab = EssStatus | 'all';

const ESS_TYPE_BADGE_VARIANT: Record<EssType, 'accent' | 'success' | 'warning' | 'error' | 'dark'> = {
  annual_leave: 'accent',
  paid_permit: 'success',
  unpaid_leave: 'warning',
  sick: 'error',
  overtime: 'dark',
};

const ESS_STATUS_BADGE_VARIANT: Record<EssStatus, 'warning' | 'success' | 'error' | 'muted'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'error',
  cancelled: 'muted',
};

export function EssApprovalsPage() {
  const { regionId, activeTimezone } = useRegionFilter();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [statusTab, setStatusTab] = useState<StatusTab>('pending');
  const [typeFilter, setTypeFilter] = useState<EssType | ''>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  // Attachment preview state
  const [previewReq, setPreviewReq] = useState<EssRequestWithEmployee | null>(null);

  // Review modal state
  const [reviewReq, setReviewReq] = useState<EssRequestWithEmployee | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'approved' | 'rejected'>('approved');
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);

  const essQuery = useQuery({
    queryKey: [
      'ess',
      'list',
      { regionId, statusTab, typeFilter, dateFrom, dateTo, page, pageSize },
    ],
    queryFn: () =>
      apiClient.getPaginated<EssRequestWithEmployee[]>('/ess', {
        query: {
          region_id: regionId ?? undefined,
          status: statusTab === 'all' ? undefined : statusTab,
          type: typeFilter || undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          page,
          page_size: pageSize,
        },
      }),
  });

  // Lightweight pending count query for tab badge
  const pendingCountQuery = useQuery({
    queryKey: ['ess', 'pending-count', { regionId }],
    queryFn: () =>
      apiClient.getPaginated<EssRequestWithEmployee[]>('/ess', {
        query: {
          region_id: regionId ?? undefined,
          status: 'pending',
          page: 1,
          page_size: 1,
        },
      }),
  });

  const rows = essQuery.data?.data ?? [];
  const pagination = essQuery.data?.meta;
  const pendingCount = pendingCountQuery.data?.meta?.total;

  const reviewMutation = useMutation({
    mutationFn: (payload: {
      id: string;
      status: 'approved' | 'rejected';
      review_notes?: string;
    }) =>
      apiClient.patch<EssRequestWithEmployee>(
        `/ess/${payload.id}/review`,
        {
          status: payload.status,
          ...(payload.review_notes ? { review_notes: payload.review_notes } : {}),
        },
        { criticalOperation: 'mutation' },
      ),
    onSuccess: (updated) => {
      toast.success(
        updated.status === 'approved' ? 'Pengajuan ESS disetujui' : 'Pengajuan ESS ditolak',
        `${updated.employee?.full_name ?? 'Karyawan'} • ${ESS_TYPE_LABELS[updated.type]}`,
      );
      setReviewReq(null);
      void queryClient.invalidateQueries({ queryKey: ['ess'] });
    },
    onError: (err) => {
      toast.error('Gagal memproses persetujuan ESS', getErrorMessage(err));
    },
  });

  const openReviewModal = (
    req: EssRequestWithEmployee,
    decision: 'approved' | 'rejected',
  ) => {
    setReviewReq(req);
    setReviewDecision(decision);
    setReviewNotes('');
    setReviewError(null);
  };

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewReq) return;

    const trimmed = reviewNotes.trim();
    const parsed = EssReviewSchema.safeParse({
      status: reviewDecision,
      review_notes: trimmed === '' ? undefined : trimmed,
    });

    if (!parsed.success) {
      setReviewError(parsed.error.issues[0]?.message ?? 'Catatan penolakan minimal 5 karakter.');
      return;
    }

    setReviewError(null);
    reviewMutation.mutate({
      id: reviewReq.id,
      status: parsed.data.status,
      review_notes: parsed.data.review_notes,
    });
  };

  const columns = useMemo<ColumnDef<EssRequestWithEmployee, unknown>[]>(
    () => [
      {
        id: 'employee',
        header: 'Karyawan',
        accessorFn: (row) => row.employee?.full_name ?? '',
        cell: ({ row }) => (
          <div className="flex flex-col">
            <span className="font-label text-label-md text-on-surface-card">
              {row.original.employee?.full_name ?? '—'}
            </span>
            <span className="font-body text-body-sm text-outline">
              <span className="font-mono text-mono-sm">
                {row.original.employee?.employee_code ?? '—'}
              </span>
              {formatPositionLabel(row.original.employee?.position, '') ? ` • ${formatPositionLabel(row.original.employee?.position, '')}` : ''}
            </span>
          </div>
        ),
      },
      {
        id: 'type',
        header: 'Jenis',
        accessorKey: 'type',
        cell: ({ row }) => (
          <Badge variant={ESS_TYPE_BADGE_VARIANT[row.original.type]}>
            {ESS_TYPE_LABELS[row.original.type]}
          </Badge>
        ),
      },
      {
        id: 'dates',
        header: 'Tanggal & Durasi',
        accessorKey: 'start_date',
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex flex-col gap-0.5">
              <span className="font-body text-body-sm text-on-surface-card tabular-nums">
                {formatDateRangeId(item.start_date, item.end_date)}
              </span>
              {item.type === 'overtime' ? (
                <span className="inline-flex items-center gap-1 font-mono text-mono-sm text-outline tabular-nums">
                  <Clock className="w-3 h-3" aria-hidden="true" />
                  {item.start_time?.slice(0, 5) ?? '—'}–{item.end_time?.slice(0, 5) ?? '—'} (
                  {item.total_hours ?? 0} jam)
                </span>
              ) : item.total_days != null ? (
                <span className="font-body text-body-sm text-outline tabular-nums">
                  {item.total_days} hari kerja
                </span>
              ) : null}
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
            <div className="flex flex-col gap-1 max-w-md">
              <span className="font-body text-body-sm text-on-surface-card">
                {item.reason}
              </span>
              {item.attachment_path && (
                <button
                  type="button"
                  onClick={() => setPreviewReq(item)}
                  className="inline-flex items-center gap-1 font-label text-label-sm text-accent hover:underline w-fit"
                >
                  <Paperclip className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate max-w-[220px]">
                    {getFileNameFromPath(item.attachment_path)}
                  </span>
                </button>
              )}
              {item.review_notes && (
                <span className="font-body text-body-sm text-outline bg-surface-muted px-2 py-1 rounded border border-border">
                  Catatan Admin: {item.review_notes}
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
          <Badge variant={ESS_STATUS_BADGE_VARIANT[row.original.status]} dot>
            {ESS_STATUS_LABELS[row.original.status]}
          </Badge>
        ),
      },
      {
        id: 'actions',
        header: () => <div className="text-right">Tindakan</div>,
        enableSorting: false,
        cell: ({ row }) => {
          const item = row.original;
          if (item.status === 'pending') {
            return (
              <div className="flex items-center justify-end gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => openReviewModal(item, 'approved')}
                  leftIcon={<Check className="w-3.5 h-3.5" />}
                >
                  Setujui
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => openReviewModal(item, 'rejected')}
                  leftIcon={<X className="w-3.5 h-3.5" />}
                >
                  Tolak
                </Button>
              </div>
            );
          }
          return (
            <div className="text-right font-mono text-mono-sm text-outline tabular-nums">
              {item.reviewed_at ? formatDateTimeId(item.reviewed_at, activeTimezone) : '—'}
            </div>
          );
        },
      },
    ],
    [activeTimezone],
  );

  return (
    <div className="flex flex-col gap-5">
      {/* Control Bar matching Stitch D8 */}
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="Filter status pengajuan ESS"
            className="inline-flex flex-wrap bg-surface-muted p-1 rounded border border-border gap-1"
          >
            {(
              [
                { value: 'pending', label: pendingCount !== undefined ? `Menunggu (${pendingCount})` : 'Menunggu' },
                { value: 'approved', label: 'Disetujui' },
                { value: 'rejected', label: 'Ditolak' },
                { value: 'cancelled', label: 'Dibatalkan' },
                { value: 'all', label: 'Semua' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={statusTab === tab.value}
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
              aria-label="Filter jenis ESS"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value as EssType | '');
                setPage(1);
              }}
              options={[
                { value: '', label: 'Semua Jenis' },
                ...ESS_TYPES.map((t) => ({ value: t, label: ESS_TYPE_LABELS[t] })),
              ]}
              wrapperClassName="w-44"
            />
            <Input
              type="date"
              aria-label="Tanggal mulai"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              wrapperClassName="w-40"
            />
            <Input
              type="date"
              aria-label="Tanggal akhir"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              wrapperClassName="w-40"
            />
            {(typeFilter || dateFrom || dateTo) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setTypeFilter('');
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
          isLoading={essQuery.isLoading}
          pagination={pagination}
          onPageChange={setPage}
          getRowId={(r) => r.id}
          emptyTitle="Tidak ada pengajuan ESS"
          emptyDescription="Belum ada pengajuan cuti, izin, sakit, atau lembur untuk filter status dan wilayah saat ini."
        />
      </Card>

      {/* Attachment Signed URL Preview Modal */}
      <SignedFilePreviewModal
        open={Boolean(previewReq)}
        onClose={() => setPreviewReq(null)}
        bucket="ess-attachments"
        path={previewReq?.attachment_path ?? null}
        title={
          previewReq
            ? `Lampiran ESS — ${previewReq.employee?.full_name ?? ''}`
            : 'Pratinjau Lampiran'
        }
      />

      {/* Approve / Reject Modal */}
      <Modal
        open={Boolean(reviewReq)}
        onClose={() => setReviewReq(null)}
        title={
          reviewDecision === 'approved'
            ? 'Setujui Pengajuan ESS'
            : 'Tolak Pengajuan ESS'
        }
        description={
          reviewReq
            ? `${reviewReq.employee?.full_name ?? ''} • ${ESS_TYPE_LABELS[reviewReq.type]} (${formatDateRangeId(reviewReq.start_date, reviewReq.end_date)})`
            : undefined
        }
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setReviewReq(null)}>
              Batal
            </Button>
            <Button
              type="submit"
              form="ess-review-form"
              variant={reviewDecision === 'approved' ? 'primary' : 'danger'}
              loading={reviewMutation.isPending}
              leftIcon={
                reviewDecision === 'approved' ? (
                  <Check className="w-4 h-4" />
                ) : (
                  <X className="w-4 h-4" />
                )
              }
            >
              {reviewDecision === 'approved' ? 'Konfirmasi Setujui' : 'Konfirmasi Tolak'}
            </Button>
          </>
        }
      >
        {reviewReq && (
          <form id="ess-review-form" onSubmit={handleReviewSubmit} className="flex flex-col gap-4">
            <div className="p-3.5 rounded-md bg-surface-muted border border-border flex flex-col gap-1.5 text-body-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-outline">Jenis Pengajuan</span>
                <Badge variant={ESS_TYPE_BADGE_VARIANT[reviewReq.type]}>
                  {ESS_TYPE_LABELS[reviewReq.type]}
                </Badge>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-outline">Rentang Tanggal</span>
                <span className="font-label text-on-surface tabular-nums">
                  {formatDateRangeId(reviewReq.start_date, reviewReq.end_date)}
                </span>
              </div>
              <div className="pt-1 border-t border-border">
                <span className="text-outline block mb-0.5">Alasan Karyawan:</span>
                <p className="text-on-surface">{reviewReq.reason}</p>
              </div>
              {reviewReq.attachment_path && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setPreviewReq(reviewReq)}
                    className="inline-flex items-center gap-1.5 font-label text-label-sm text-accent hover:underline"
                  >
                    <Paperclip className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Lihat Lampiran ({getFileNameFromPath(reviewReq.attachment_path)})</span>
                  </button>
                </div>
              )}
            </div>

            <Textarea
              label={
                reviewDecision === 'rejected'
                  ? 'Catatan Penolakan (Wajib min. 5 karakter)'
                  : 'Catatan Persetujuan (Opsional)'
              }
              value={reviewNotes}
              onChange={(e) => setReviewNotes(e.target.value)}
              placeholder={
                reviewDecision === 'rejected'
                  ? 'Jelaskan alasan penolakan agar karyawan dapat memperbaiki pengajuan...'
                  : 'Tambahkan catatan jika diperlukan...'
              }
              rows={3}
              required={reviewDecision === 'rejected'}
              error={reviewError ?? undefined}
            />
          </form>
        )}
      </Modal>
    </div>
  );
}

export default EssApprovalsPage;
