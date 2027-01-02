import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Download,
  FileSpreadsheet,
  FileText,
  PenTool,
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
import { reloadQueryGroup } from '@/core/query/realtimeSync';
import {
  clearFormDraft,
  hasFormDraft,
  loadFormDraft,
  saveFormDraft,
} from '@/core/storage/formDraftCache';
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
import { fetchAllPages } from '@/features/admin-ops/pagination';
import { extractManualNote } from '@/features/payroll/payrollHelpers';
import {
  PayslipSignaturePanel,
  loadLocalPayslipSignature,
} from '@/features/payroll/PayslipSignaturePanel';

type PublishedFilter = '' | 'draft' | 'published';

export function LoansPayslipsPage() {
  const [initialNow] = useState(() => new Date());
  const { regionId, activeRegion, activeTimezone } = useRegionFilter();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [periodMonth, setPeriodMonth] = useState<number>(initialNow.getMonth() + 1);
  const [periodYear, setPeriodYear] = useState<number>(initialNow.getFullYear());
  const [publishedFilter, setPublishedFilter] = useState<PublishedFilter>('');
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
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
  const [overrideLateDeduction, setOverrideLateDeduction] = useState('');
  const [overrideAbsentDeduction, setOverrideAbsentDeduction] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const slipDraftKey = editSlip ? `modal:payslip-draft:${editSlip.id}` : null;
  const slipHydratedRef = useRef<string | null>(null);
  const slipBaselineRef = useRef<string>('');

  useEffect(() => {
    if (!slipDraftKey || slipHydratedRef.current !== slipDraftKey) return;
    const payload = {
      otherDeductions,
      overrideLateDeduction,
      overrideAbsentDeduction,
      overrideReason,
      manualNote,
    };
    if (JSON.stringify(payload) === slipBaselineRef.current) {
      clearFormDraft(slipDraftKey);
    } else {
      saveFormDraft(slipDraftKey, payload);
    }
  }, [
    slipDraftKey,
    otherDeductions,
    overrideLateDeduction,
    overrideAbsentDeduction,
    overrideReason,
    manualNote,
  ]);

  // Publish confirmation modal (null = closed, 'batch' = whole period/satker, Payslip = single)
  const [publishTarget, setPublishTarget] = useState<'batch' | Payslip | null>(null);
  const [generateConfirmOpen, setGenerateConfirmOpen] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);

  const currentYear = initialNow.getFullYear();
  const yearOptions = useMemo(() => getYearOptions(currentYear), [currentYear]);
  const periodLabel = formatPeriodLabel(periodMonth, periodYear);
  const satkerLabel = activeRegion?.name ?? 'Semua Satker';

  // Debounce server-side search (Wave 5B: GET /payslips?search=...)
  useEffect(() => {
    const trimmed = searchTerm.trim().slice(0, 100);
    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmed);
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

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
      { regionId, periodYear, periodMonth, publishedFilter, debouncedSearch, page, pageSize },
    ],
    queryFn: () =>
      apiClient.getPaginated<Payslip[]>('/payslips', {
        query: {
          satker_id: regionId ?? undefined,
          period_year: periodYear,
          period_month: periodMonth,
          is_published:
            publishedFilter === '' ? undefined : publishedFilter === 'published',
          search: debouncedSearch || undefined,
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
    mutationFn: (vars: {
      periodYear: number;
      periodMonth: number;
      regionId: string | null;
      periodLabel: string;
      satkerLabel: string;
    }) =>
      apiClient.post<GeneratePayslipsResult>(
        '/payslips/generate',
        {
          period_year: vars.periodYear,
          period_month: vars.periodMonth,
          ...(vars.regionId ? { satker_id: vars.regionId } : {}),
        },
        { criticalOperation: 'mutation', timeoutMs: 30_000, lockKey: 'payslips:generate' },
      ),
    onSuccess: (res, vars) => {
      setLastGenerateSummary({
        result: res,
        periodLabel: vars.periodLabel,
        satkerLabel: vars.satkerLabel,
      });
      toast.success(
        'Generate draft slip selesai',
        `${res.generated_count} draft dibuat/diperbarui, ${res.skipped_published_count} sudah terbit dilewati.`,
      );
      setGenerateConfirmOpen(false);
      void reloadQueryGroup(queryClient, 'payslips', true);
    },
    onError: (err) => {
      toast.error('Gagal generate slip gaji', getErrorMessage(err));
    },
  });

  const patchDraftMutation = useMutation({
    mutationFn: (payload: {
      id: string;
      other_deductions_idr: number;
      manual_note: string;
      late_deduction_idr?: number;
      absent_deduction_idr?: number;
      override_reason?: string;
    }) => {
      const body = UpdatePayslipRequestSchema.parse({
        other_deductions_idr: payload.other_deductions_idr,
        ...(payload.late_deduction_idr !== undefined
          ? { late_deduction_idr: payload.late_deduction_idr }
          : {}),
        ...(payload.absent_deduction_idr !== undefined
          ? { absent_deduction_idr: payload.absent_deduction_idr }
          : {}),
        ...(payload.override_reason ? { override_reason: payload.override_reason } : {}),
        breakdown_detail: { manual_note: payload.manual_note },
      });
      return apiClient.patch<Payslip>(`/payslips/${payload.id}`, body, {
        criticalOperation: 'mutation',
      });
    },
    onSuccess: (updated, vars) => {
      clearFormDraft(`modal:payslip-draft:${vars.id}`);
      const displayName = updated.employee_name || editSlip?.employee_name || 'Karyawan';
      toast.success(
        'Draft slip diperbarui',
        `${displayName} • Gaji Bersih: ${formatRupiah(updated.net_salary_idr)}`,
      );
      setEditSlip(null);
      void reloadQueryGroup(queryClient, 'payslips', true);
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
      void reloadQueryGroup(queryClient, 'payslips', true);
    },
    onError: (err) => {
      toast.error('Gagal menerbitkan slip gaji', getErrorMessage(err));
    },
  });

  const handleExportExcel = async () => {
    if (isExportingExcel) return;
    setIsExportingExcel(true);
    try {
      const allSlips = await fetchAllPages<Payslip>('/payslips', {
        satker_id: regionId ?? undefined,
        period_year: String(periodYear),
        period_month: String(periodMonth),
        is_published:
          publishedFilter === '' ? undefined : String(publishedFilter === 'published'),
        search: debouncedSearch || undefined,
      });

      const statusLabel =
        publishedFilter === 'published'
          ? 'Terbit'
          : publishedFilter === 'draft'
            ? 'Draft'
            : 'Semua Status (Draft & Terbit)';

      const { exportPayslipsToExcel } = await import('@/features/documents/payrollReports');
      const filename = await exportPayslipsToExcel(allSlips, {
        periodMonth,
        periodYear,
        satkerLabel,
        statusLabel,
        searchQuery: debouncedSearch || undefined,
      });
      toast.success('Export Excel berhasil diunduh', `${filename} (${allSlips.length} data)`);
    } catch (err) {
      toast.error('Gagal export rekap gaji', getErrorMessage(err));
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handleDownloadPayslipPdf = async (slip: Payslip) => {
    setDownloadingPdfId(slip.id);
    try {
      const {
        downloadPayslipPdfV2,
        resolveCompanyLogoDataUrl,
        resolvePayslipSignatureDataUrl,
      } = await import('@/features/payroll/payrollHelpers');
      const localSig = loadLocalPayslipSignature();
      const candidateSlip: Payslip = {
        ...slip,
        signer_name: slip.signer_name ?? (localSig?.signer_name || undefined),
        signer_title: slip.signer_title ?? (localSig?.signer_title || undefined),
        signer_signature_url: slip.signer_signature_url ?? (localSig?.signature_url || undefined),
      };
      const [resolvedSig, logoDataUrl] = await Promise.all([
        resolvePayslipSignatureDataUrl(candidateSlip),
        resolveCompanyLogoDataUrl(),
      ]);
      downloadPayslipPdfV2(
        {
          ...candidateSlip,
          signature_url: resolvedSig ?? candidateSlip.signature_url,
          signer_signature_url: resolvedSig ?? candidateSlip.signer_signature_url,
        },
        { logoDataUrl },
      );
    } catch (err) {
      toast.error('Gagal membuat PDF slip gaji', getErrorMessage(err));
    } finally {
      setDownloadingPdfId(null);
    }
  };

  const openEditDraft = (slip: Payslip) => {
    const key = `modal:payslip-draft:${slip.id}`;
    const base = {
      otherDeductions: String(slip.other_deductions_idr),
      overrideLateDeduction: String(slip.late_deduction_idr),
      overrideAbsentDeduction: String(slip.absent_deduction_idr),
      overrideReason: '',
      manualNote: extractManualNote(slip.breakdown_detail),
    };
    const restored = hasFormDraft(key) ? loadFormDraft(key, base) : base;
    slipBaselineRef.current = JSON.stringify(base);
    setEditSlip(slip);
    setOtherDeductions(restored.otherDeductions);
    setOverrideLateDeduction(restored.overrideLateDeduction ?? base.overrideLateDeduction);
    setOverrideAbsentDeduction(restored.overrideAbsentDeduction ?? base.overrideAbsentDeduction);
    setOverrideReason(restored.overrideReason ?? '');
    setManualNote(restored.manualNote);
    slipHydratedRef.current = key;
    setEditError(null);
  };

  const handleEditSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!editSlip || patchDraftMutation.isPending) return;

    if (otherDeductions.trim() === '') {
      setEditError('Potongan manual wajib diisi (minimal 0).');
      return;
    }
    const amount = Number(otherDeductions);
    if (!Number.isInteger(amount) || amount < 0) {
      setEditError('Potongan manual harus berupa bilangan bulat ≥ 0.');
      return;
    }

    if (overrideLateDeduction.trim() === '' || overrideAbsentDeduction.trim() === '') {
      setEditError('Nominal potongan sistem tidak boleh kosong (isi 0 jika tidak ada).');
      return;
    }
    const lateVal = Number(overrideLateDeduction);
    const absentVal = Number(overrideAbsentDeduction);
    const hasSystemOverride =
      lateVal !== editSlip.late_deduction_idr || absentVal !== editSlip.absent_deduction_idr;

    if (hasSystemOverride) {
      if (!Number.isInteger(lateVal) || lateVal < 0 || !Number.isInteger(absentVal) || absentVal < 0) {
        setEditError('Potongan sistem harus berupa bilangan bulat ≥ 0.');
        return;
      }
      if (overrideReason.trim().length < 5) {
        setEditError('Alasan perubahan potongan sistem wajib diisi minimal 5 karakter.');
        return;
      }
    }

    setEditError(null);
    patchDraftMutation.mutate({
      id: editSlip.id,
      other_deductions_idr: amount,
      manual_note: manualNote.trim(),
      ...(hasSystemOverride
        ? {
            late_deduction_idr: lateVal,
            absent_deduction_idr: absentVal,
            override_reason: overrideReason.trim(),
          }
        : {}),
    });
  };

  const isBatchBusy = generateMutation.isPending || publishMutation.isPending;

  const columns = useMemo<ColumnDef<Payslip, unknown>[]>(
    () => [
      {
        id: 'employee',
        header: 'Karyawan',
        accessorKey: 'employee_name',
        cell: ({ row }) => {
          const slip = row.original;
          return (
            <div className="flex flex-col min-w-[180px] max-w-[240px]">
              <span className="font-label text-label-md text-on-surface-card truncate" title={slip.employee_name}>
                {slip.employee_name}
              </span>
              <span className="font-mono text-[12px] text-outline truncate">
                {slip.employee_code ?? '—'}
                {slip.position_name ? ` · ${slip.position_name}` : ''}
              </span>
              <span className="font-body text-[12px] text-outline truncate" title={slip.satker_name}>
                {slip.satker_name}
              </span>
            </div>
          );
        },
      },
      {
        id: 'attendance',
        header: 'Hadir',
        enableSorting: false,
        cell: ({ row }) => {
          const s = row.original;
          return (
            <div className="font-mono text-[12px] text-on-surface-muted tabular-nums whitespace-nowrap">
              H:{s.total_present_days} · T:{s.total_late_count} · C:{s.total_leave_days} · S:{s.total_sick_days} · A:{s.total_absent_days}
            </div>
          );
        },
      },
      {
        id: 'gross',
        header: () => <div className="text-right">Bruto</div>,
        accessorFn: (r) => r.base_salary_idr + r.allowance_idr,
        cell: ({ row }) => (
          <div className="text-right font-mono text-[12px] text-on-surface-card tabular-nums whitespace-nowrap">
            {formatRupiah(row.original.base_salary_idr + row.original.allowance_idr)}
          </div>
        ),
      },
      {
        id: 'deductions',
        header: () => <div className="text-right">Potongan</div>,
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
            <div className="text-right font-mono text-[12px] text-error tabular-nums whitespace-nowrap">
              {total > 0 ? `-${formatRupiah(total)}` : formatRupiah(0)}
            </div>
          );
        },
      },
      {
        id: 'net',
        header: () => <div className="text-right">Gaji Bersih</div>,
        accessorKey: 'net_salary_idr',
        cell: ({ row }) => (
          <div className="text-right font-mono text-[12px] font-semibold text-on-surface-card tabular-nums whitespace-nowrap">
            {formatRupiah(row.original.net_salary_idr)}
          </div>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        accessorKey: 'is_published',
        cell: ({ row }) => (
          <Badge variant={row.original.is_published ? 'success' : 'warning'} size="sm" dot className="whitespace-nowrap">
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
            <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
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
                    disabled={isBatchBusy}
                    data-testid={`admin-payslip-edit-${slip.id}`}
                    leftIcon={<Pencil className="w-3.5 h-3.5" />}
                    onClick={() => openEditDraft(slip)}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={isBatchBusy}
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
    [isBatchBusy],
  );

  return (
    <div className="flex flex-col gap-5">
      {/* Control Bar */}
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Select
              aria-label="Bulan periode"
              disabled={isBatchBusy}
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
              disabled={isBatchBusy}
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
              aria-label="Cari karyawan"
              placeholder="Cari nama, NIK, atau email..."
              maxLength={100}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              leftIcon={<Search className="w-4 h-4 text-outline" />}
              wrapperClassName="w-56"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              data-testid="admin-payslip-signature-btn"
              leftIcon={<PenTool className="w-4 h-4 text-accent" />}
              onClick={() => setSignatureModalOpen(true)}
            >
              TTD Digital
            </Button>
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
              disabled={isBatchBusy}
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
              disabled={!canBatchPublish || isBatchBusy}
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
          emptyTitle={searchTerm.trim() ? 'Karyawan tidak ditemukan' : 'Belum ada slip gaji'}
          emptyDescription={
            searchTerm.trim()
              ? `Tidak ada slip gaji yang cocok dengan "${searchTerm.trim()}" pada periode ${periodLabel}.`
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
            ? `${formatPeriodLabel(detailSlip.period_month, detailSlip.period_year)} (${detailSlip.period_start_date} s.d. ${detailSlip.period_end_date}) • ${detailSlip.satker_name}${
                detailSlip.bank_account_number
                  ? ` • Rek: ${detailSlip.bank_name ? `${detailSlip.bank_name} ` : ''}${detailSlip.bank_account_number}${
                      detailSlip.bank_account_name ? ` (a.n. ${detailSlip.bank_account_name})` : ''
                    }`
                  : ''
              }`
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
                {detailSlip.bpjs_kesehatan_employee_idr > 0 && (
                  <div className="flex justify-between">
                    <span className="text-outline">BPJS Kesehatan</span>
                    <span className="font-mono text-error tabular-nums">-{formatRupiah(detailSlip.bpjs_kesehatan_employee_idr)}</span>
                  </div>
                )}
                {detailSlip.bpjs_tk_employee_idr > 0 && (
                  <div className="flex justify-between">
                    <span className="text-outline">BPJS TK</span>
                    <span className="font-mono text-error tabular-nums">-{formatRupiah(detailSlip.bpjs_tk_employee_idr)}</span>
                  </div>
                )}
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
            Anda dapat menyesuaikan potongan manual maupun meng-override potongan tercatat sistem sebelum slip diterbitkan. Semua perubahan tercatat di audit log.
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
          {editSlip && (
            <div className="rounded-md border border-border bg-surface p-3 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-label-sm text-on-surface-card">
                  Penyesuaian Potongan Sistem (Opsional)
                </span>
                <span className="font-body text-[11px] text-outline">
                  Wajib isi alasan jika nominal diubah
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Denda Terlambat (IDR)"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={overrideLateDeduction}
                  onChange={(e) => setOverrideLateDeduction(e.target.value)}
                  hint={`Tercatat sistem: ${formatRupiah(editSlip.late_deduction_idr)}`}
                />
                <Input
                  label="Potongan Alpha (IDR)"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={overrideAbsentDeduction}
                  onChange={(e) => setOverrideAbsentDeduction(e.target.value)}
                  hint={`Tercatat sistem: ${formatRupiah(editSlip.absent_deduction_idr)}`}
                />
              </div>
              {(Number(overrideLateDeduction) !== editSlip.late_deduction_idr ||
                Number(overrideAbsentDeduction) !== editSlip.absent_deduction_idr) && (
                <Input
                  label="Alasan Override Potongan Sistem"
                  required
                  maxLength={500}
                  placeholder="Contoh: Dispensasi keterlambatan karena tugas luar mendadak..."
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                />
              )}
              <div className="flex items-center justify-between pt-2 border-t border-border text-body-sm">
                <span className="font-label text-outline">Estimasi Gaji Bersih Baru</span>
                <span className="font-mono font-semibold text-accent tabular-nums">
                  {formatRupiah(
                    Math.max(
                      0,
                      editSlip.base_salary_idr +
                        editSlip.allowance_idr -
                        Math.max(0, Number(overrideLateDeduction) || 0) -
                        Math.max(0, Number(overrideAbsentDeduction) || 0) -
                        editSlip.bpjs_kesehatan_employee_idr -
                        editSlip.bpjs_tk_employee_idr -
                        Math.max(0, Number(otherDeductions) || 0),
                    ),
                  )}
                </span>
              </div>
            </div>
          )}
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

      {/* Global Digital Signature Modal (Wave 7B) */}
      <Modal
        open={signatureModalOpen}
        onClose={() => setSignatureModalOpen(false)}
        title="Pengaturan TTD Digital Slip Gaji"
        description="Tanda tangan global ini akan otomatis disematkan pada blok pengesahan seluruh dokumen PDF Slip Gaji."
        size="lg"
      >
        <PayslipSignaturePanel />
      </Modal>

      {/* Generate Draft Confirmation Modal */}
      <Modal
        open={generateConfirmOpen}
        onClose={() => !generateMutation.isPending && setGenerateConfirmOpen(false)}
        preventClose={generateMutation.isPending}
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
                if (generateMutation.isPending) return;
                generateMutation.mutate({
                  periodYear,
                  periodMonth,
                  regionId,
                  periodLabel,
                  satkerLabel,
                });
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
        preventClose={publishMutation.isPending}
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
              onClick={() => {
                if (publishMutation.isPending || !publishTarget) return;
                publishMutation.mutate(publishTarget);
              }}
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
