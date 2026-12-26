import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Download,
  FileSpreadsheet,
  FileText,
  Pencil,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import {
  UpdatePayslipRequestSchema,
  type GeneratePayslipsResult,
  type Payslip,
  type PublishPayslipsResult,
} from '@hris/shared';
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
  MONTH_OPTIONS,
  formatDateTimeId,
  formatPeriodLabel,
  formatRupiah,
  getErrorMessage,
  getYearOptions,
} from '@/features/admin-hr/formatters';
import { downloadBlob } from '@/features/admin-ops/format';
import { extractManualNote } from '@/features/payroll/payrollHelpers';

type PublishedFilter = '' | 'draft' | 'published';

export function LoansPayslipsPage() {
  const now = new Date();
  const { regionId, activeRegion, activeTimezone } = useRegionFilter();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [periodMonth, setPeriodMonth] = useState<number>(now.getMonth() + 1);
  const [periodYear, setPeriodYear] = useState<number>(now.getFullYear());
  const [publishedFilter, setPublishedFilter] = useState<PublishedFilter>('');
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [lastGenerateSummary, setLastGenerateSummary] = useState<{
    result: GeneratePayslipsResult;
    periodLabel: string;
    satkerLabel: string;
  } | null>(null);
  const [detailSlip, setDetailSlip] = useState<Payslip | null>(null);

  // Edit Draft modal
  const [editSlip, setEditSlip] = useState<Payslip | null>(null);
  const [otherDeductions, setOtherDeductions] = useState('0');
  const [manualNote, setManualNote] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  // Publish confirmation modal (null = closed, 'batch' = whole period/satker, Payslip = single)
  const [publishTarget, setPublishTarget] = useState<'batch' | Payslip | null>(null);
  const [generateConfirmOpen, setGenerateConfirmOpen] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);

  const yearOptions = useMemo(() => getYearOptions(now.getFullYear()), [now]);
  const periodLabel = formatPeriodLabel(periodMonth, periodYear);
  const satkerLabel = activeRegion?.name ?? 'Semua Satker';

  // Reset pagination and stale generate banner when period or global Satker changes
  useEffect(() => {
    setPage(1);
    setLastGenerateSummary(null);
  }, [regionId, periodMonth, periodYear]);

  const payslipsQuery = useQuery({
    queryKey: [
      'payslips',
      'list',
      'admin',
      { regionId, periodYear, periodMonth, publishedFilter, page, pageSize },
    ],
    queryFn: () =>
      apiClient.getPaginated<Payslip[]>('/payslips', {
        query: {
          satker_id: regionId ?? undefined,
          period_year: periodYear,
          period_month: periodMonth,
          is_published:
            publishedFilter === '' ? undefined : publishedFilter === 'published',
          page,
          limit: pageSize,
        },
      }),
  });

  const rawRows = payslipsQuery.data?.data ?? [];
  const pagination = payslipsQuery.data?.meta;

  const rows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return rawRows;
    return rawRows.filter(
      (r) =>
        r.employee_name.toLowerCase().includes(q) ||
        (r.employee_code ?? '').toLowerCase().includes(q) ||
        r.satker_name.toLowerCase().includes(q),
    );
  }, [rawRows, searchTerm]);

  const draftCountOnPage = useMemo(
    () => rawRows.filter((r) => !r.is_published).length,
    [rawRows],
  );

  // Batch publish operates across the entire period/Satker, not just the active page.
  // Only disable when there are no slips at all, filter is strictly published, or a single-page result has 0 drafts.
  const canBatchPublish = useMemo(() => {
    if (payslipsQuery.isLoading || payslipsQuery.isError) return false;
    if (publishedFilter === 'published') return false;
    const total = pagination?.total ?? rawRows.length;
    if (total === 0) return false;
    if (publishedFilter === 'draft') return true;
    const totalPages = pagination?.total_pages ?? 1;
    return totalPages > 1 || draftCountOnPage > 0;
  }, [payslipsQuery.isLoading, payslipsQuery.isError, publishedFilter, pagination, rawRows.length, draftCountOnPage]);

  const generateMutation = useMutation({
    mutationFn: () =>
      apiClient.post<GeneratePayslipsResult>(
        '/payslips/generate',
        {
          period_year: periodYear,
          period_month: periodMonth,
          ...(regionId ? { satker_id: regionId } : {}),
        },
        { criticalOperation: 'mutation', timeoutMs: 30_000 },
      ),
    onSuccess: (res) => {
      setLastGenerateSummary({
        result: res,
        periodLabel,
        satkerLabel,
      });
      toast.success(
        'Generate draft slip selesai',
        `${res.generated_count} draft dibuat/diperbarui, ${res.skipped_published_count} sudah terbit dilewati.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['payslips'] });
    },
    onError: (err) => {
      toast.error('Gagal generate slip gaji', getErrorMessage(err));
    },
  });

  const patchDraftMutation = useMutation({
    mutationFn: (payload: { id: string; other_deductions_idr: number; manual_note: string }) => {
      const body = UpdatePayslipRequestSchema.parse({
        other_deductions_idr: payload.other_deductions_idr,
        breakdown_detail: { manual_note: payload.manual_note },
      });
      return apiClient.patch<Payslip>(`/payslips/${payload.id}`, body, {
        criticalOperation: 'mutation',
      });
    },
    onSuccess: (updated) => {
      const displayName = updated.employee_name || editSlip?.employee_name || 'Karyawan';
      toast.success(
        'Draft slip diperbarui',
        `${displayName} • Gaji Bersih: ${formatRupiah(updated.net_salary_idr)}`,
      );
      setEditSlip(null);
      void queryClient.invalidateQueries({ queryKey: ['payslips'] });
    },
    onError: (err) => {
      const msg = getErrorMessage(err, 'Gagal memperbarui draft slip.');
      setEditError(msg);
      toast.error('Gagal mengubah draft slip', msg);
    },
  });

  const publishMutation = useMutation({
    mutationFn: (target: 'batch' | Payslip) => {
      const body =
        target === 'batch'
          ? {
              period_year: periodYear,
              period_month: periodMonth,
              ...(regionId ? { satker_id: regionId } : {}),
            }
          : { payslip_ids: [target.id] };

      return apiClient.post<PublishPayslipsResult>('/payslips/publish', body, {
        criticalOperation: 'mutation',
      });
    },
    onSuccess: (res) => {
      toast.success(
        'Slip gaji diterbitkan',
        `${res.published_count} slip kini bersifat final dan dapat dilihat karyawan.`,
      );
      setPublishTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['payslips'] });
    },
    onError: (err) => {
      toast.error('Gagal menerbitkan slip gaji', getErrorMessage(err));
    },
  });

  const handleExportExcel = async () => {
    setIsExportingExcel(true);
    try {
      const { blob, filename } = await apiClient.getBlob('/payslips/export', {
        query: {
          period_year: periodYear,
          period_month: periodMonth,
          satker_id: regionId ?? undefined,
        },
      });
      const fallback = `rekap-gaji-${periodYear}-${String(periodMonth).padStart(2, '0')}.xlsx`;
      downloadBlob(blob, filename ?? fallback);
      toast.success('Export Excel berhasil diunduh', filename ?? fallback);
    } catch (err) {
      toast.error('Gagal export rekap gaji', getErrorMessage(err));
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handleDownloadPayslipPdf = async (slip: Payslip) => {
    setDownloadingPdfId(slip.id);
    try {
      const { blob, filename } = await apiClient.getBlob(`/payslips/${slip.id}/pdf`);
      const fallback = `slip-gaji-${(slip.employee_code || slip.id).replace(/[^a-zA-Z0-9_-]/g, '_')}-${slip.period_year}-${String(slip.period_month).padStart(2, '0')}.pdf`;
      downloadBlob(blob, filename ?? fallback);
    } catch (err) {
      toast.error('Gagal mengunduh PDF slip gaji', getErrorMessage(err));
    } finally {
      setDownloadingPdfId(null);
    }
  };

  const openEditDraft = (slip: Payslip) => {
    setEditSlip(slip);
    setOtherDeductions(String(slip.other_deductions_idr));
    setManualNote(extractManualNote(slip.breakdown_detail));
    setEditError(null);
  };

  const handleEditSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!editSlip) return;

    const amount = Number(otherDeductions);
    if (!Number.isInteger(amount) || amount < 0) {
      setEditError('Potongan manual harus berupa bilangan bulat ≥ 0.');
      return;
    }

    setEditError(null);
    patchDraftMutation.mutate({
      id: editSlip.id,
      other_deductions_idr: amount,
      manual_note: manualNote.trim(),
    });
  };

  const columns = useMemo<ColumnDef<Payslip, unknown>[]>(
    () => [
      {
        id: 'employee',
        header: 'Karyawan',
        accessorKey: 'employee_name',
        cell: ({ row }) => {
          const slip = row.original;
          return (
            <div className="flex flex-col">
              <span className="font-label text-label-md text-on-surface-card">
                {slip.employee_name}
              </span>
              <span className="font-body text-body-sm text-outline">
                <span className="font-mono text-mono-sm">{slip.employee_code ?? '—'}</span>
                {slip.position_name ? ` • ${slip.position_name}` : ''}
                {` • ${slip.satker_name}`}
              </span>
            </div>
          );
        },
      },
      {
        id: 'attendance',
        header: 'Ringkasan Hadir',
        enableSorting: false,
        cell: ({ row }) => {
          const s = row.original;
          return (
            <div className="font-mono text-mono-sm text-on-surface-muted tabular-nums">
              H:{s.total_present_days} • T:{s.total_late_count} • C:{s.total_leave_days} • S:{s.total_sick_days} • A:{s.total_absent_days}
            </div>
          );
        },
      },
      {
        id: 'gross',
        header: 'Bruto (Gaji + Tunj.)',
        accessorFn: (r) => r.base_salary_idr + r.allowance_idr,
        cell: ({ row }) => (
          <span className="font-mono text-mono-sm text-on-surface-card tabular-nums">
            {formatRupiah(row.original.base_salary_idr + row.original.allowance_idr)}
          </span>
        ),
      },
      {
        id: 'deductions',
        header: 'Total Potongan',
        accessorFn: (r) =>
          r.late_deduction_idr +
          r.absent_deduction_idr +
          r.bpjs_kesehatan_employee_idr +
          r.bpjs_tk_employee_idr +
          r.other_deductions_idr,
        cell: ({ row }) => {
          const s = row.original;
          const total =
            s.late_deduction_idr +
            s.absent_deduction_idr +
            s.bpjs_kesehatan_employee_idr +
            s.bpjs_tk_employee_idr +
            s.other_deductions_idr;
          return (
            <span className="font-mono text-mono-sm text-error tabular-nums">
              {total > 0 ? `-${formatRupiah(total)}` : formatRupiah(0)}
            </span>
          );
        },
      },
      {
        id: 'net',
        header: 'Gaji Bersih',
        accessorKey: 'net_salary_idr',
        cell: ({ row }) => (
          <span className="font-mono text-mono-sm font-semibold text-on-surface-card tabular-nums">
            {formatRupiah(row.original.net_salary_idr)}
          </span>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        accessorKey: 'is_published',
        cell: ({ row }) => (
          <Badge variant={row.original.is_published ? 'success' : 'warning'} dot>
            {row.original.is_published ? 'Terbit' : 'Draft'}
          </Badge>
        ),
      },
      {
        id: 'actions',
        header: () => <div className="text-right">Aksi</div>,
        enableSorting: false,
        cell: ({ row }) => {
          const slip = row.original;
          return (
            <div className="flex items-center justify-end gap-1.5 flex-wrap">
              <Button
                variant="ghost"
                size="sm"
                data-testid={`admin-payslip-detail-${slip.id}`}
                leftIcon={<FileText className="w-3.5 h-3.5" />}
                onClick={() => setDetailSlip(slip)}
              >
                Detail
              </Button>
              {!slip.is_published && (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    data-testid={`admin-payslip-edit-${slip.id}`}
                    leftIcon={<Pencil className="w-3.5 h-3.5" />}
                    onClick={() => openEditDraft(slip)}
                  >
                    Ubah Draft
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    data-testid={`admin-payslip-publish-${slip.id}`}
                    leftIcon={<Send className="w-3.5 h-3.5" />}
                    onClick={() => setPublishTarget(slip)}
                  >
                    Terbitkan
                  </Button>
                </>
              )}
            </div>
          );
        },
      },
    ],
    [],
  );

  return (
    <div className="flex flex-col gap-5">
      {/* Control Bar */}
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Select
              aria-label="Bulan periode"
              value={String(periodMonth)}
              onChange={(e) => {
                setPeriodMonth(Number(e.target.value));
                setPage(1);
              }}
              options={MONTH_OPTIONS}
              wrapperClassName="w-36"
            />
            <Select
              aria-label="Tahun periode"
              value={String(periodYear)}
              onChange={(e) => {
                setPeriodYear(Number(e.target.value));
                setPage(1);
              }}
              options={yearOptions}
              wrapperClassName="w-28"
            />
            <Select
              aria-label="Filter status slip"
              value={publishedFilter}
              onChange={(e) => {
                setPublishedFilter(e.target.value as PublishedFilter);
                setPage(1);
              }}
              options={[
                { value: '', label: 'Semua Status' },
                { value: 'draft', label: 'Draft' },
                { value: 'published', label: 'Terbit' },
              ]}
              wrapperClassName="w-36"
            />
            <Input
              aria-label="Cari karyawan pada halaman ini"
              placeholder="Cari di halaman ini..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              leftIcon={<Search className="w-4 h-4 text-outline" />}
              wrapperClassName="w-48"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              data-testid="admin-payslip-export-btn"
              loading={isExportingExcel}
              leftIcon={<FileSpreadsheet className="w-4 h-4 text-on-success-bg" />}
              onClick={() => void handleExportExcel()}
            >
              Export Excel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              data-testid="admin-payslip-generate-btn"
              loading={generateMutation.isPending}
              leftIcon={<RefreshCw className="w-4 h-4" />}
              onClick={() => setGenerateConfirmOpen(true)}
            >
              Generate Draft
            </Button>
            <Button
              variant="primary"
              size="sm"
              data-testid="admin-payslip-publish-batch-btn"
              disabled={!canBatchPublish}
              leftIcon={<Send className="w-4 h-4" />}
              onClick={() => setPublishTarget('batch')}
            >
              Terbitkan Massal
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Generate Summary Banner (missing compensation / skipped published) */}
      {lastGenerateSummary && (
        <div className="rounded-md border border-border bg-surface-card p-4 flex flex-wrap items-center justify-between gap-3 text-body-sm">
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className={`w-4 h-4 mt-0.5 shrink-0 ${
                lastGenerateSummary.result.missing_compensation_count > 0
                  ? 'text-warning'
                  : 'text-success'
              }`}
              aria-hidden="true"
            />
            <div className="flex flex-col gap-0.5">
              <p className="font-label text-on-surface">
                Ringkasan Generate {lastGenerateSummary.periodLabel} ({lastGenerateSummary.satkerLabel})
              </p>
              <p className="text-on-surface-muted tabular-nums">
                Draft dibuat/diperbarui: <strong>{lastGenerateSummary.result.generated_count}</strong> •
                Sudah terbit (dilewati): <strong>{lastGenerateSummary.result.skipped_published_count}</strong> •
                Belum punya kompensasi: <strong>{lastGenerateSummary.result.missing_compensation_count}</strong>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {lastGenerateSummary.result.missing_compensation_count > 0 && (
              <Link
                to={`/admin/potongan${regionId ? `?region_id=${encodeURIComponent(regionId)}` : ''}`}
                className="font-label text-label-sm text-accent hover:underline"
              >
                Kelola Kompensasi →
              </Link>
            )}
            <Button variant="ghost" size="sm" onClick={() => setLastGenerateSummary(null)}>
              Tutup
            </Button>
          </div>
        </div>
      )}

      {/* Payslip Table */}
      <Card className="overflow-hidden">
        <DataTable
          columns={columns}
          data={rows}
          isLoading={payslipsQuery.isLoading}
          isError={payslipsQuery.isError}
          errorTitle="Gagal memuat daftar slip gaji"
          errorMessage={getErrorMessage(payslipsQuery.error, 'Terjadi gangguan saat memuat data slip gaji. Jangan generate ulang sebelum data berhasil dimuat.')}
          onRetry={() => void payslipsQuery.refetch()}
          pagination={pagination}
          onPageChange={setPage}
          getRowId={(r) => r.id}
          emptyTitle={searchTerm.trim() ? 'Tidak ditemukan pada halaman ini' : 'Belum ada slip gaji'}
          emptyDescription={
            searchTerm.trim()
              ? `Tidak ada karyawan yang cocok dengan "${searchTerm.trim()}" di halaman ${pagination?.page ?? 1}. Coba pindah halaman di bawah atau hapus kata kunci.`
              : `Klik "Generate Draft" untuk menghitung slip gaji periode ${periodLabel}.`
          }
        />
      </Card>

      {/* Detail & Client PDF Modal */}
      <Modal
        open={Boolean(detailSlip)}
        onClose={() => setDetailSlip(null)}
        title={detailSlip ? `Slip Gaji — ${detailSlip.employee_name}` : 'Detail Slip Gaji'}
        description={
          detailSlip
            ? `${formatPeriodLabel(detailSlip.period_month, detailSlip.period_year)} (${detailSlip.period_start_date} s.d. ${detailSlip.period_end_date}) • ${detailSlip.satker_name}`
            : undefined
        }
        size="lg"
        footer={
          <>
            {detailSlip && (
              <Button
                variant="secondary"
                data-testid="modal-payslip-download-pdf-btn"
                loading={downloadingPdfId === detailSlip.id}
                leftIcon={<Download className="w-4 h-4" />}
                onClick={() => void handleDownloadPayslipPdf(detailSlip)}
              >
                Unduh PDF
              </Button>
            )}
            <Button variant="primary" onClick={() => setDetailSlip(null)}>
              Tutup
            </Button>
          </>
        }
      >
        {detailSlip && (
          <div className="flex flex-col gap-4 text-body-sm">
            <div className="flex items-center justify-between">
              <span className="text-outline">
                Dibuat: {formatDateTimeId(detailSlip.generated_at, activeTimezone)}
              </span>
              <Badge variant={detailSlip.is_published ? 'success' : 'warning'} dot>
                {detailSlip.is_published ? 'Terbit (Final)' : 'Draft'}
              </Badge>
            </div>

            {detailSlip.is_published && (
              <div className="rounded border border-info/30 bg-info-bg px-3 py-2 text-body-sm text-on-info-bg">
                Slip gaji ini sudah <strong>Terbit (Final)</strong> dan terkunci permanen — tidak dapat diubah atau di-generate ulang.
              </div>
            )}

            <div className="grid grid-cols-5 gap-2 text-center">
              {[
                ['Hadir', `${detailSlip.total_present_days} hr`],
                ['Telat', `${detailSlip.total_late_count}x`],
                ['Cuti', `${detailSlip.total_leave_days} hr`],
                ['Sakit', `${detailSlip.total_sick_days} hr`],
                ['Alpha', `${detailSlip.total_absent_days} hr`],
              ].map(([label, val]) => (
                <div key={label} className="rounded border border-border bg-surface p-2">
                  <div className="text-outline text-label-sm">{label}</div>
                  <div className="font-mono font-semibold text-on-surface tabular-nums">{val}</div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded border border-border p-3 flex flex-col gap-1.5">
                <span className="font-label text-on-surface">Pendapatan</span>
                <div className="flex justify-between">
                  <span className="text-outline">Gaji Pokok</span>
                  <span className="font-mono tabular-nums">{formatRupiah(detailSlip.base_salary_idr)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-outline">Tunjangan Tetap</span>
                  <span className="font-mono tabular-nums">{formatRupiah(detailSlip.allowance_idr)}</span>
                </div>
              </div>

              <div className="rounded border border-border p-3 flex flex-col gap-1.5">
                <span className="font-label text-on-surface">Potongan</span>
                <div className="flex justify-between">
                  <span className="text-outline">Denda Telat</span>
                  <span className="font-mono text-error tabular-nums">-{formatRupiah(detailSlip.late_deduction_idr)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-outline">Potongan Alpha</span>
                  <span className="font-mono text-error tabular-nums">-{formatRupiah(detailSlip.absent_deduction_idr)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-outline">BPJS Kesehatan</span>
                  <span className="font-mono text-error tabular-nums">-{formatRupiah(detailSlip.bpjs_kesehatan_employee_idr)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-outline">BPJS TK</span>
                  <span className="font-mono text-error tabular-nums">-{formatRupiah(detailSlip.bpjs_tk_employee_idr)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-outline">Potongan Lainnya</span>
                  <span className="font-mono text-error tabular-nums">-{formatRupiah(detailSlip.other_deductions_idr)}</span>
                </div>
              </div>
            </div>

            {extractManualNote(detailSlip.breakdown_detail) && (
              <div className="rounded bg-surface-muted border border-border px-3 py-2 text-on-surface-muted">
                <strong className="text-on-surface">Catatan Potongan Manual: </strong>
                {extractManualNote(detailSlip.breakdown_detail)}
              </div>
            )}

            <div className="rounded-md bg-surface-muted border border-border px-4 py-3 flex items-center justify-between">
              <span className="font-label text-label-md text-on-surface">Gaji Bersih Diterima</span>
              <span className="font-title text-title-md text-brand-yn-blue tabular-nums">
                {formatRupiah(detailSlip.net_salary_idr)}
              </span>
            </div>
          </div>
        )}
      </Modal>

      {/* Edit Draft Payslip Modal */}
      <Modal
        open={Boolean(editSlip)}
        onClose={() => !patchDraftMutation.isPending && setEditSlip(null)}
        title="Ubah Potongan Manual (Draft)"
        description={
          editSlip
            ? `${editSlip.employee_name} • Gaji bersih akan dihitung ulang otomatis oleh server.`
            : undefined
        }
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={patchDraftMutation.isPending}
              onClick={() => setEditSlip(null)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="payslip-draft-form"
              variant="primary"
              data-testid="modal-payslip-edit-submit-btn"
              loading={patchDraftMutation.isPending}
            >
              Simpan Perubahan
            </Button>
          </>
        }
      >
        <form id="payslip-draft-form" noValidate onSubmit={handleEditSubmit} className="flex flex-col gap-4">
          <div className="rounded border border-info/30 bg-info-bg px-3 py-2 text-body-sm text-on-info-bg">
            Form ini hanya mengubah potongan manual &amp; catatan draft. Untuk mengubah gaji pokok, tunjangan, BPJS, atau denda absensi, perbarui melalui menu <strong>Kompensasi</strong> atau <strong>Koreksi Absensi</strong> lalu jalankan <strong>Generate Draft</strong> ulang.
          </div>
          <Input
            label="Potongan Lainnya / Manual (IDR)"
            type="number"
            inputMode="numeric"
            step={1}
            min={0}
            required
            value={otherDeductions}
            onChange={(e) => setOtherDeductions(e.target.value)}
          />
          <Textarea
            label="Catatan Penyesuaian (Opsional)"
            rows={3}
            maxLength={500}
            value={manualNote}
            onChange={(e) => setManualNote(e.target.value)}
            placeholder="Contoh: Cicilan kasbon tahap 2 atau koreksi tunjangan..."
          />
          {editError && (
            <div className="rounded bg-error-bg border border-error/30 px-3 py-2 text-body-sm text-on-error-bg">
              {editError}
            </div>
          )}
        </form>
      </Modal>

      {/* Generate Draft Confirmation Modal */}
      <Modal
        open={generateConfirmOpen}
        onClose={() => !generateMutation.isPending && setGenerateConfirmOpen(false)}
        title={`Generate Draft Slip Gaji (${periodLabel})?`}
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={generateMutation.isPending}
              onClick={() => setGenerateConfirmOpen(false)}
            >
              Batal
            </Button>
            <Button
              variant="primary"
              loading={generateMutation.isPending}
              onClick={() => {
                setGenerateConfirmOpen(false);
                generateMutation.mutate();
              }}
            >
              Ya, Generate Draft
            </Button>
          </>
        }
      >
        <p className="font-body text-body-sm text-on-surface-muted">
          Sistem akan menghitung ulang seluruh slip gaji berstatus <strong>Draft</strong> untuk periode{' '}
          <strong>{periodLabel}</strong> ({satkerLabel}). Slip yang sudah <strong>Terbit (Final)</strong> tidak akan terpengaruh.
        </p>
      </Modal>

      {/* Publish Confirmation Modal */}
      <Modal
        open={Boolean(publishTarget)}
        onClose={() => !publishMutation.isPending && setPublishTarget(null)}
        title={publishTarget === 'batch' ? 'Terbitkan Slip Gaji Massal?' : 'Terbitkan Slip Gaji?'}
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={publishMutation.isPending}
              onClick={() => setPublishTarget(null)}
            >
              Batal
            </Button>
            <Button
              variant="primary"
              data-testid="modal-payslip-publish-confirm-btn"
              loading={publishMutation.isPending}
              onClick={() => publishTarget && publishMutation.mutate(publishTarget)}
            >
              Ya, Terbitkan
            </Button>
          </>
        }
      >
        <p className="font-body text-body-sm text-on-surface-muted">
          {publishTarget === 'batch'
            ? `Semua slip berstatus Draft pada periode ${periodLabel} (${satkerLabel}) akan diterbitkan ke karyawan. Slip yang sudah terbit bersifat permanen (immutable) dan tidak dapat diubah lagi.`
            : `Slip gaji ${publishTarget?.employee_name ?? ''} untuk periode ${periodLabel} akan diterbitkan dan menjadi permanen (immutable).`}
        </p>
      </Modal>
    </div>
  );
}

export default LoansPayslipsPage;
