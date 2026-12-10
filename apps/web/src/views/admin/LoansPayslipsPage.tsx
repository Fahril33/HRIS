import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Calendar,
  Download,
  FileText,
  Info,
  Printer,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import {
  DEDUCTION_CALC_TYPE_LABELS,
  DEDUCTION_CATEGORY_LABELS,
  type DeductionStatus,
} from '@hris/shared';
import { cn } from '@/lib/cn';
import { useAuth } from '@/core/auth/AuthContext';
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
  useToast,
} from '@/components/ui';
import {
  MONTH_OPTIONS,
  formatPeriodLabel,
  formatRupiah,
  getErrorMessage,
  getYearOptions,
} from '@/features/admin-hr/formatters';
import {
  computeFinalDeduction,
  computeTakeHomePay,
  exportPayslipToPdf,
  parseDeductionBreakdown,
} from '@/features/admin-hr/deductionExporters';
import type {
  FinalizeDeductionsResult,
  GenerateDeductionsResult,
  MonthlyDeductionWithRelations,
} from '@/features/admin-hr/types';

type PayslipTab = 'payslips' | 'kasbon';

export function LoansPayslipsPage() {
  const now = new Date();
  const { isSuperAdmin } = useAuth();
  const { regionId, activeRegion } = useRegionFilter();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<PayslipTab>('payslips');
  const [periodMonth, setPeriodMonth] = useState<number>(now.getMonth() + 1);
  const [periodYear, setPeriodYear] = useState<number>(now.getFullYear());
  const [statusFilter, setStatusFilter] = useState<DeductionStatus | ''>('');
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [selectedSlip, setSelectedSlip] = useState<MonthlyDeductionWithRelations | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);

  const yearOptions = useMemo(() => getYearOptions(now.getFullYear()), [now]);
  const periodLabel = formatPeriodLabel(periodMonth, periodYear);
  const regionName = activeRegion?.name ?? 'Semua Wilayah';

  const monthlyQuery = useQuery({
    queryKey: [
      'deductions',
      'monthly',
      'payslips',
      { regionId, periodMonth, periodYear, statusFilter, page, pageSize },
    ],
    queryFn: () =>
      apiClient.getPaginated<MonthlyDeductionWithRelations[]>('/deductions/monthly', {
        query: {
          region_id: regionId ?? undefined,
          period_month: periodMonth,
          period_year: periodYear,
          status: statusFilter || undefined,
          page,
          page_size: pageSize,
        },
      }),
  });

  const rawRows = monthlyQuery.data?.data ?? [];
  const pagination = monthlyQuery.data?.meta;

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return rawRows;
    return rawRows.filter((row) => {
      const name = row.employee?.full_name?.toLowerCase() ?? '';
      const code = row.employee?.employee_code?.toLowerCase() ?? '';
      const region = row.region?.name?.toLowerCase() ?? '';
      return name.includes(q) || code.includes(q) || region.includes(q);
    });
  }, [rawRows, searchTerm]);

  const hasFinalized = rawRows.some((r) => r.status === 'finalized');
  const hasDraft = rawRows.some((r) => r.status === 'draft');

  const kpi = useMemo(() => {
    let totalAbsensiDeduction = 0;
    let totalTakeHome = 0;
    let salaryMissingCount = 0;

    for (const row of filteredRows) {
      const calc = computeTakeHomePay(row);
      totalAbsensiDeduction += calc.finalDeduction;
      if (calc.hasBaseSalary) {
        totalTakeHome += calc.estimatedTakeHome;
      } else {
        salaryMissingCount += 1;
      }
    }

    return {
      employeeCount: searchTerm.trim() ? filteredRows.length : (pagination?.total ?? filteredRows.length),
      totalAbsensiDeduction,
      totalTakeHome,
      salaryMissingCount,
    };
  }, [filteredRows, pagination, searchTerm]);

  const generateMutation = useMutation({
    mutationFn: () =>
      apiClient.post<GenerateDeductionsResult>(
        '/deductions/generate',
        {
          period_month: periodMonth,
          period_year: periodYear,
          ...(regionId ? { region_id: regionId } : {}),
        },
        { criticalOperation: 'mutation', lockKey: 'deductions:generate' },
      ),
    onSuccess: (res) => {
      toast.success(
        'Kalkulasi slip gaji diperbarui',
        `${res.generated_count} data karyawan periode ${formatPeriodLabel(res.period_month, res.period_year)} berhasil dihitung.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['deductions', 'monthly'] });
    },
    onError: (err) => {
      toast.error('Gagal generate ulang', getErrorMessage(err));
    },
  });

  const publishMutation = useMutation({
    mutationFn: () =>
      apiClient.post<FinalizeDeductionsResult>(
        '/deductions/finalize',
        {
          period_month: periodMonth,
          period_year: periodYear,
          ...(regionId ? { region_id: regionId } : {}),
        },
        { criticalOperation: 'mutation', lockKey: 'deductions:finalize' },
      ),
    onSuccess: (res) => {
      toast.success(
        'Slip gaji berhasil diterbitkan',
        `${res.finalized_count} slip gaji periode ${formatPeriodLabel(res.period_month, res.period_year)} kini tersedia untuk karyawan.`,
      );
      setPublishOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['deductions', 'monthly'] });
    },
    onError: (err) => {
      toast.error('Gagal menerbitkan slip gaji', getErrorMessage(err));
    },
  });

  const columns = useMemo<ColumnDef<MonthlyDeductionWithRelations, unknown>[]>(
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
            <div className="flex items-center gap-2 text-outline">
              <span className="font-mono text-mono-sm tabular-nums">
                {row.original.employee?.employee_code ?? '—'}
              </span>
              {row.original.region?.name && (
                <span className="font-body text-body-sm">• {row.original.region.name}</span>
              )}
            </div>
          </div>
        ),
      },
      {
        id: 'base_salary',
        header: () => <div className="text-right">Gaji Pokok</div>,
        accessorFn: (row) => row.employee?.base_salary ?? -1,
        cell: ({ row }) => {
          const { hasBaseSalary, baseSalary } = computeTakeHomePay(row.original);
          return (
            <div className="text-right font-body text-body-md tabular-nums">
              {hasBaseSalary ? (
                <span className="text-on-surface-card">{formatRupiah(baseSalary)}</span>
              ) : (
                <Badge variant="muted">Belum diisi</Badge>
              )}
            </div>
          );
        },
      },
      {
        id: 'deduction',
        header: () => <div className="text-right">Pot. Absensi</div>,
        accessorFn: (row) => computeFinalDeduction(row),
        cell: ({ row }) => {
          const ded = computeFinalDeduction(row.original);
          return (
            <div
              className={cn(
                'text-right font-body text-body-md tabular-nums',
                ded > 0 ? 'text-on-error-bg' : 'text-outline',
              )}
            >
              {ded > 0 ? `-${formatRupiah(ded)}` : 'Rp 0'}
            </div>
          );
        },
      },
      {
        id: 'kasbon',
        header: () => (
          <div className="text-right text-on-warning-bg">Pot. Kasbon</div>
        ),
        enableSorting: false,
        cell: () => (
          <div className="text-right font-label text-label-md text-on-warning-bg bg-warning-bg/40 px-2 py-1 rounded tabular-nums">
            Rp 0
          </div>
        ),
      },
      {
        id: 'take_home',
        header: () => <div className="text-right">Estimasi Gaji Bersih</div>,
        accessorFn: (row) => computeTakeHomePay(row).estimatedTakeHome,
        cell: ({ row }) => {
          const { hasBaseSalary, estimatedTakeHome } = computeTakeHomePay(row.original);
          return (
            <div className="text-right font-title text-title-md text-on-surface-card tabular-nums">
              {hasBaseSalary ? formatRupiah(estimatedTakeHome) : '—'}
            </div>
          );
        },
      },
      {
        id: 'status',
        header: 'Status',
        accessorKey: 'status',
        cell: ({ row }) =>
          row.original.status === 'finalized' ? (
            <Badge variant="success" dot>
              Terbit
            </Badge>
          ) : (
            <Badge variant="warning" dot>
              Draft
            </Badge>
          ),
      },
      {
        id: 'actions',
        header: () => <div className="text-right">Aksi</div>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSelectedSlip(row.original)}
              leftIcon={<FileText className="w-3.5 h-3.5 text-accent" />}
            >
              Lihat Slip
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                exportPayslipToPdf(row.original);
                toast.success('Slip gaji PDF diunduh');
              }}
              aria-label={`Unduh PDF slip ${row.original.employee?.full_name ?? ''}`}
              leftIcon={<Download className="w-3.5 h-3.5" />}
            >
              PDF
            </Button>
          </div>
        ),
      },
    ],
    [toast],
  );

  // Any records with manual adjustment > 0 as reference note on Kasbon tab
  const positiveManualAdjustments = useMemo(
    () => rawRows.filter((r) => Number(r.manual_adjustment) > 0),
    [rawRows],
  );

  const selectedSlipCalc = selectedSlip ? computeTakeHomePay(selectedSlip) : null;
  const selectedSlipBreakdown = selectedSlip
    ? parseDeductionBreakdown(selectedSlip.breakdown_json)
    : null;

  return (
    <div className="flex flex-col gap-5">
      {/* Top Header Bar matching Stitch D5 */}
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="Tab Kasbon dan Slip Gaji"
            className="inline-flex bg-surface-muted p-1 rounded border border-border gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'payslips'}
              onClick={() => setActiveTab('payslips')}
              className={cn(
                'px-3 py-1.5 rounded-sm font-label text-label-md transition-colors',
                activeTab === 'payslips'
                  ? 'bg-surface-card text-on-surface-card shadow-sm'
                  : 'text-on-surface-muted hover:text-on-surface',
              )}
            >
              Generator Slip Gaji
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'kasbon'}
              onClick={() => setActiveTab('kasbon')}
              className={cn(
                'px-3 py-1.5 rounded-sm font-label text-label-md transition-colors',
                activeTab === 'kasbon'
                  ? 'bg-surface-card text-on-surface-card shadow-sm'
                  : 'text-on-surface-muted hover:text-on-surface',
              )}
            >
              Daftar Kasbon
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Calendar className="w-4 h-4 text-outline hidden sm:block" aria-hidden="true" />
            <Select
              aria-label="Pilih bulan"
              value={String(periodMonth)}
              onChange={(e) => {
                setPeriodMonth(Number(e.target.value));
                setPage(1);
              }}
              options={MONTH_OPTIONS}
              wrapperClassName="w-36"
            />
            <Select
              aria-label="Pilih tahun"
              value={String(periodYear)}
              onChange={(e) => {
                setPeriodYear(Number(e.target.value));
                setPage(1);
              }}
              options={yearOptions}
              wrapperClassName="w-24"
            />

            {activeTab === 'payslips' && (
              <>
                <Select
                  aria-label="Filter status slip"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as DeductionStatus | '');
                    setPage(1);
                  }}
                  options={[
                    { value: '', label: 'Semua Status' },
                    { value: 'draft', label: 'Draft' },
                    { value: 'finalized', label: 'Terbit' },
                  ]}
                  wrapperClassName="w-32"
                />

                <Button
                  variant="secondary"
                  loading={generateMutation.isPending}
                  disabled={hasFinalized}
                  onClick={() => generateMutation.mutate()}
                  leftIcon={<RefreshCw className="w-4 h-4 text-outline" />}
                >
                  Generate Ulang
                </Button>

                {isSuperAdmin && (
                  <Button
                    variant="primary"
                    disabled={!hasDraft}
                    onClick={() => setPublishOpen(true)}
                    leftIcon={<Send className="w-4 h-4" />}
                  >
                    Terbitkan Slip Gaji
                  </Button>
                )}
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {activeTab === 'payslips' ? (
        <>
          {/* 4-card KPI Strip matching Stitch D5 */}
          <section
            aria-label="Ringkasan Penggajian dan Kasbon"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch"
          >
            <article className="bg-surface-card border border-border rounded-md p-4 shadow-sm flex flex-col justify-between gap-2">
              <span className="font-body text-body-sm text-outline">
                Total Karyawan ({periodLabel})
              </span>
              <span className="font-headline text-headline-lg text-on-surface-card tabular-nums">
                {kpi.employeeCount}
              </span>
            </article>

            <article className="bg-surface-card border border-border rounded-md p-4 shadow-sm flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-body text-body-sm text-outline">Total Potongan Kasbon</span>
                <Badge variant="muted">Belum Aktif</Badge>
              </div>
              <span className="font-headline text-headline-lg text-on-warning-bg tabular-nums">
                Rp 0
              </span>
            </article>

            <article className="bg-surface-card border border-border rounded-md p-4 shadow-sm flex flex-col justify-between gap-2">
              <span className="font-body text-body-sm text-outline">Total Potongan Absensi</span>
              <span className="font-headline text-headline-lg text-on-error-bg tabular-nums">
                {formatRupiah(kpi.totalAbsensiDeduction)}
              </span>
            </article>

            <article className="bg-surface-card border border-border rounded-md p-4 shadow-sm flex flex-col justify-between gap-2">
              <span className="font-body text-body-sm text-outline">
                Estimasi Gaji Bersih Dibayarkan
              </span>
              <div className="flex flex-col">
                <span className="font-headline text-headline-lg text-on-success-bg tabular-nums">
                  {formatRupiah(kpi.totalTakeHome)}
                </span>
                {kpi.salaryMissingCount > 0 && (
                  <span className="font-body text-body-sm text-outline">
                    {kpi.salaryMissingCount} karyawan belum memiliki gaji pokok
                  </span>
                )}
              </div>
            </article>
          </section>

          {/* Search bar + Table */}
          <Card className="overflow-hidden">
            <div className="px-4 py-3 border-b border-border bg-surface/50 flex flex-wrap items-center justify-between gap-3">
              <Input
                aria-label="Cari karyawan di halaman ini"
                placeholder="Filter nama, NIK, atau wilayah pada halaman ini..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                leftIcon={<Search className="w-4 h-4" />}
                wrapperClassName="w-full sm:w-80"
              />
              <span className="font-body text-body-sm text-outline">
                Sumber data: rekap potongan bulanan &amp; gaji pokok profil ({regionName})
              </span>
            </div>

            <DataTable
              columns={columns}
              data={filteredRows}
              isLoading={monthlyQuery.isLoading}
              pagination={pagination}
              onPageChange={setPage}
              getRowId={(r) => r.id}
              emptyTitle={`Belum ada data slip gaji untuk ${periodLabel}`}
              emptyDescription={`Klik "Generate Ulang" untuk menghitung potongan dan estimasi take-home pay karyawan wilayah ${regionName}.`}
              emptyAction={
                <Button
                  variant="primary"
                  loading={generateMutation.isPending}
                  onClick={() => generateMutation.mutate()}
                  leftIcon={<RefreshCw className="w-4 h-4" />}
                >
                  Hitung &amp; Buat Draft
                </Button>
              }
            />
          </Card>
        </>
      ) : (
        <div className="flex flex-col gap-4">
          <Card>
            <CardContent className="p-6 flex flex-col gap-4">
              <div className="flex items-start gap-3 p-4 rounded-md bg-accent-bg/60 border border-accent/20">
                <Info className="w-5 h-5 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex flex-col gap-1.5">
                  <h2 className="font-title text-title-md text-on-accent-bg">
                    Nota Transparansi Modul Kasbon (Pinjaman Karyawan)
                  </h2>
                  <p className="font-body text-body-sm text-on-surface">
                    Pada rilis basis data saat ini, tabel pencatatan pinjaman/cicilan kasbon karyawan belum tersedia di backend. Untuk menjaga akurasi finansial tanpa data fiktif, kolom <strong>Potongan Kasbon</strong> pada generator slip gaji secara eksplisit bernilai <strong>Rp 0</strong>.
                  </p>
                  <p className="font-body text-body-sm text-on-surface-muted">
                    Apabila terdapat pemotongan khusus sementara pada periode {periodLabel}, admin dapat mencatatnya melalui fitur <strong>Penyesuaian Manual</strong> pada halaman <em>Generator Potongan</em> disertai catatan audit wajib.
                  </p>
                </div>
              </div>

              {positiveManualAdjustments.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h3 className="font-label text-label-md text-on-surface">
                    Penyesuaian Manual Positif pada {periodLabel} ({positiveManualAdjustments.length} data)
                  </h3>
                  <div className="border border-border rounded-md overflow-hidden divide-y divide-border">
                    {positiveManualAdjustments.map((item) => (
                      <div
                        key={item.id}
                        className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-surface-card"
                      >
                        <div className="flex flex-col">
                          <span className="font-label text-label-md text-on-surface">
                            {item.employee?.full_name ?? '—'} ({item.employee?.employee_code ?? '—'})
                          </span>
                          <span className="font-body text-body-sm text-outline">
                            {item.adjustment_note || 'Tanpa catatan'}
                          </span>
                        </div>
                        <span className="font-label text-label-md text-on-error-bg tabular-nums">
                          +{formatRupiah(item.manual_adjustment)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Printable Slip Gaji Preview Modal */}
      <Modal
        open={Boolean(selectedSlip)}
        onClose={() => setSelectedSlip(null)}
        title="Pratinjau Slip Gaji Karyawan"
        description={
          selectedSlip
            ? `${selectedSlip.employee?.full_name ?? ''} • ${formatPeriodLabel(selectedSlip.period_month, selectedSlip.period_year)}`
            : undefined
        }
        size="lg"
        footer={
          selectedSlip && (
            <>
              <Button variant="secondary" onClick={() => setSelectedSlip(null)}>
                Tutup
              </Button>
              <Button
                variant="secondary"
                onClick={() => window.print()}
                leftIcon={<Printer className="w-4 h-4" />}
              >
                Cetak Layar
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  exportPayslipToPdf(selectedSlip);
                  toast.success('Slip gaji PDF berhasil diunduh');
                }}
                leftIcon={<Download className="w-4 h-4" />}
              >
                Unduh Slip PDF
              </Button>
            </>
          )
        }
      >
        {selectedSlip && selectedSlipCalc && (
          <div className="flex flex-col gap-4 border border-border rounded-md p-5 bg-surface-card">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-border">
              <div>
                <p className="font-title text-title-lg text-on-surface">AbsensiPro HRIS</p>
                <p className="font-body text-body-sm text-outline">
                  Slip Gaji Periode {formatPeriodLabel(selectedSlip.period_month, selectedSlip.period_year)}
                </p>
              </div>
              <Badge variant={selectedSlip.status === 'finalized' ? 'success' : 'warning'} dot>
                {selectedSlip.status === 'finalized' ? 'TERBIT (FINALIZED)' : 'DRAFT'}
              </Badge>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-body-sm">
              <div>
                <span className="text-outline block">Nama Karyawan</span>
                <span className="font-label text-on-surface">
                  {selectedSlip.employee?.full_name ?? '—'}
                </span>
              </div>
              <div>
                <span className="text-outline block">NIK</span>
                <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                  {selectedSlip.employee?.employee_code ?? '—'}
                </span>
              </div>
              <div>
                <span className="text-outline block">Wilayah</span>
                <span className="font-label text-on-surface">
                  {selectedSlip.region?.name ?? '—'}
                </span>
              </div>
              <div>
                <span className="text-outline block">Basis Hari Kerja</span>
                <span className="font-label text-on-surface tabular-nums">
                  {selectedSlip.working_days_basis} hari
                </span>
              </div>
            </div>

            <div className="border border-border rounded-md overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-muted border-b border-border">
                  <tr>
                    <th className="px-3 py-2.5 font-label text-label-md text-on-surface-muted">
                      Komponen
                    </th>
                    <th className="px-3 py-2.5 font-label text-label-md text-on-surface-muted text-right">
                      Nominal
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-body-sm">
                  <tr>
                    <td className="px-3 py-2.5 font-label text-on-surface">Gaji Pokok Bulanan</td>
                    <td className="px-3 py-2.5 text-right font-label text-on-surface tabular-nums">
                      {selectedSlipCalc.hasBaseSalary
                        ? formatRupiah(selectedSlipCalc.baseSalary)
                        : 'Belum diatur'}
                    </td>
                  </tr>

                  {selectedSlipBreakdown && selectedSlipBreakdown.items.length > 0 ? (
                    selectedSlipBreakdown.items.map((item, idx) => (
                      <tr key={`${item.rule_id ?? idx}-${item.category}`}>
                        <td className="px-3 py-2.5 text-on-surface-muted">
                          Potongan {DEDUCTION_CATEGORY_LABELS[item.category]} — {item.rule_name} (
                          {item.occurrences}x
                          {item.minutes > 0 ? `, ${item.minutes} mnt` : ''},{' '}
                          {DEDUCTION_CALC_TYPE_LABELS[item.calc_type]})
                        </td>
                        <td className="px-3 py-2.5 text-right text-on-error-bg tabular-nums">
                          -{formatRupiah(item.amount)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td className="px-3 py-2.5 text-on-surface-muted">
                        Potongan Kehadiran Sistem
                      </td>
                      <td className="px-3 py-2.5 text-right text-outline tabular-nums">
                        {selectedSlip.total_deduction_amount > 0
                          ? `-${formatRupiah(selectedSlip.total_deduction_amount)}`
                          : 'Rp 0'}
                      </td>
                    </tr>
                  )}

                  {Number(selectedSlip.manual_adjustment) !== 0 && (
                    <tr>
                      <td className="px-3 py-2.5 text-on-surface-muted">
                        Penyesuaian Manual
                        {selectedSlip.adjustment_note ? ` (${selectedSlip.adjustment_note})` : ''}
                      </td>
                      <td
                        className={cn(
                          'px-3 py-2.5 text-right tabular-nums',
                          Number(selectedSlip.manual_adjustment) > 0
                            ? 'text-on-error-bg'
                            : 'text-on-success-bg',
                        )}
                      >
                        {Number(selectedSlip.manual_adjustment) > 0
                          ? `-${formatRupiah(selectedSlip.manual_adjustment)}`
                          : `+${formatRupiah(Math.abs(Number(selectedSlip.manual_adjustment)))}`}
                      </td>
                    </tr>
                  )}

                  <tr className="bg-warning-bg/30">
                    <td className="px-3 py-2.5 text-on-warning-bg">
                      Potongan Kasbon (Modul kasbon belum aktif)
                    </td>
                    <td className="px-3 py-2.5 text-right text-on-warning-bg tabular-nums">
                      Rp 0
                    </td>
                  </tr>
                </tbody>
                <tfoot className="bg-accent-bg/60 border-t border-border">
                  <tr>
                    <td className="px-3 py-3 font-title text-title-md text-on-accent-bg">
                      Estimasi Gaji Bersih (Take-Home Pay)
                    </td>
                    <td className="px-3 py-3 text-right font-headline text-title-lg text-on-accent-bg tabular-nums">
                      {selectedSlipCalc.hasBaseSalary
                        ? formatRupiah(selectedSlipCalc.estimatedTakeHome)
                        : 'Gaji pokok belum diisi'}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}
      </Modal>

      {/* Publish / Finalize Slip Confirmation Modal */}
      <Modal
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        title="Terbitkan Slip Gaji (Finalisasi Periode)"
        description={`Periode ${periodLabel} • ${regionName}`}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPublishOpen(false)}>
              Batal
            </Button>
            <Button
              variant="primary"
              loading={publishMutation.isPending}
              onClick={() => publishMutation.mutate()}
              leftIcon={<Send className="w-4 h-4" />}
            >
              Terbitkan Sekarang
            </Button>
          </>
        }
      >
        <div className="p-3.5 rounded-md bg-warning-bg border border-warning/30 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-on-warning-bg shrink-0 mt-0.5" aria-hidden="true" />
          <p className="font-body text-body-sm text-on-warning-bg">
            Menerbitkan slip gaji akan mengunci status potongan periode <strong>{periodLabel}</strong> ({regionName}) menjadi <strong>Finalized</strong> sehingga slip gaji langsung dapat dilihat dan diunduh karyawan.
          </p>
        </div>
      </Modal>
    </div>
  );
}

export default LoansPayslipsPage;
