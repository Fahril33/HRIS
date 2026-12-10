import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Info,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { DEDUCTION_CATEGORY_LABELS } from '@hris/shared';
import { Badge, Button, Card, CardContent } from '@/components/ui';
import { apiClient } from '@/core/connection/apiClient';
import {
  formatMonthYear,
  formatRupiah,
  getMonthDateRange,
  parseDeductionBreakdown,
  shiftMonthYear,
} from '@/features/mobile/formatters';
import { downloadEmployeePayslipPdf } from '@/features/mobile/payslipPdf';
import type {
  AuthMeProfile,
  EssRequestRecord,
  MonthlyDeductionRecord,
} from '@/features/mobile/types';

export function PayslipLoansPage() {
  const initialDate = useMemo(() => new Date(), []);
  const [period, setPeriod] = useState<{ month: number; year: number }>({
    month: initialDate.getMonth() + 1,
    year: initialDate.getFullYear(),
  });

  const { data: profile } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => apiClient.get<AuthMeProfile>('/auth/me'),
    staleTime: 5 * 60 * 1000,
  });

  const { data: monthlyDeductions = [], isLoading } = useQuery({
    queryKey: ['deductions', 'monthly', 'payslip', period.year, period.month],
    queryFn: () =>
      apiClient.get<MonthlyDeductionRecord[]>('/deductions/monthly', {
        query: {
          period_month: period.month,
          period_year: period.year,
          page_size: 5,
        },
      }),
  });

  const { dateFrom, dateTo } = useMemo(
    () => getMonthDateRange(period.month, period.year),
    [period.month, period.year],
  );

  const { data: approvedOvertimes = [] } = useQuery({
    queryKey: ['ess', 'overtime-approved', period.year, period.month],
    queryFn: () =>
      apiClient.get<EssRequestRecord[]>('/ess', {
        query: {
          type: 'overtime',
          status: 'approved',
          date_from: dateFrom,
          date_to: dateTo,
          page_size: 50,
        },
      }),
  });

  const approvedOvertimeHours = useMemo(
    () =>
      Math.round(
        approvedOvertimes.reduce((sum, item) => sum + Number(item.total_hours ?? 0), 0) * 100,
      ) / 100,
    [approvedOvertimes],
  );

  const deduction = monthlyDeductions[0] ?? null;
  const breakdown = useMemo(
    () => (deduction ? parseDeductionBreakdown(deduction.breakdown_json) : null),
    [deduction],
  );

  const baseSalary = Number(deduction?.employee?.base_salary ?? profile?.base_salary ?? 0);
  const autoDeductionAmount = deduction ? Number(deduction.total_deduction_amount) : 0;
  const manualAdjustment = deduction ? Number(deduction.manual_adjustment) : 0;
  const totalDeduction = Math.max(0, autoDeductionAmount + manualAdjustment);
  const netPay = Math.max(0, baseSalary - totalDeduction);

  const handleDownloadPdf = () => {
    if (!profile) return;
    downloadEmployeePayslipPdf({
      profile,
      month: period.month,
      year: period.year,
      deduction,
      approvedOvertimeHours,
    });
  };

  return (
    <div className="flex flex-col gap-3.5">
      {/* Contextual Slip Sub-Header & Period Selector matching Stitch M5 */}
      <div className="flex items-center justify-between gap-2 bg-surface-card border border-border rounded-md px-3 py-2.5 shadow-sm">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            to="/m/profil"
            aria-label="Kembali ke Profil"
            className="p-1 rounded text-on-surface-muted hover:bg-surface-muted hover:text-on-surface"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          </Link>
          <h2 className="font-title text-title-md text-on-surface truncate">Slip Gaji Saya</h2>
        </div>

        <div className="shrink-0 inline-flex items-center gap-1 bg-primary text-on-primary rounded-full px-2 py-1">
          <button
            type="button"
            aria-label="Bulan sebelumnya"
            onClick={() => setPeriod((p) => shiftMonthYear(p.month, p.year, -1))}
            className="p-0.5 text-on-primary/80 hover:text-on-primary"
          >
            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <span className="font-label text-label-sm text-on-primary px-1 tabular-nums">
            {formatMonthYear(period.month, period.year)}
          </span>
          <button
            type="button"
            aria-label="Bulan berikutnya"
            onClick={() => setPeriod((p) => shiftMonthYear(p.month, p.year, 1))}
            className="p-0.5 text-on-primary/80 hover:text-on-primary"
          >
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Hero Card (Slate Navy) */}
      <section className="bg-primary text-on-primary rounded-md p-5 shadow-sm flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-body text-body-sm text-on-primary/80">
            Gaji Bersih Diterima (Take Home Pay)
          </span>
          <Badge variant={deduction ? 'success' : 'warning'} size="sm">
            {deduction ? 'Terbit' : 'Belum Terbit'}
          </Badge>
        </div>

        {isLoading ? (
          <div className="h-9 w-48 rounded bg-primary-soft animate-pulse" />
        ) : (
          <p className="font-display text-display-lg-mobile text-on-primary tabular-nums">
            {formatRupiah(netPay)}
          </p>
        )}

        <div className="pt-2.5 border-t border-on-primary/15">
          <p className="font-body text-body-sm text-on-primary/80 tabular-nums">
            {profile?.full_name ?? 'Karyawan'} • NIK {profile?.employee_code ?? '-'} •{' '}
            {profile?.work_location?.name ?? profile?.region?.name ?? 'Penempatan Aktif'}
          </p>
        </div>
      </section>

      {!isLoading && !deduction && (
        <div className="rounded-md border border-accent/25 bg-accent-bg px-3.5 py-2.5 flex items-start gap-2.5 text-on-accent-bg">
          <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="font-body text-body-sm">
            Rekap potongan periode <span className="font-label">{formatMonthYear(period.month, period.year)}</span> belum difinalisasi oleh Super Admin. Nominal di atas menampilkan gaji pokok sebelum potongan final.
          </p>
        </div>
      )}

      {/* Breakdown Card 1: Pendapatan (Green left accent) */}
      <Card className="border-l-4 border-l-success">
        <CardContent className="p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-border">
            <h3 className="font-title text-title-md text-on-surface-card">Pendapatan</h3>
            <TrendingUp className="w-4 h-4 text-success" aria-hidden="true" />
          </div>

          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-body text-body-md text-on-surface-muted">Gaji Pokok</span>
              <span className="font-label text-label-lg text-on-surface-card tabular-nums">
                {formatRupiah(baseSalary)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-body text-body-md text-on-surface-muted tabular-nums">
                Lembur Disetujui ({approvedOvertimeHours} Jam)
              </span>
              <span className="font-label text-label-md text-outline tabular-nums">
                {approvedOvertimeHours > 0 ? 'Tercatat' : '-'}
              </span>
            </div>
          </div>

          <div className="pt-2.5 border-t border-border flex items-center justify-between gap-2">
            <span className="font-label text-label-md text-on-surface">Subtotal Pendapatan</span>
            <span className="font-title text-title-md text-on-success-bg tabular-nums">
              {formatRupiah(baseSalary)}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Breakdown Card 2: Potongan (Red left accent) */}
      <Card className="border-l-4 border-l-error">
        <CardContent className="p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-border">
            <h3 className="font-title text-title-md text-on-surface-card">
              Potongan &amp; Penyesuaian
            </h3>
            <TrendingDown className="w-4 h-4 text-error" aria-hidden="true" />
          </div>

          <div className="flex flex-col gap-2.5">
            {breakdown && breakdown.items.length > 0 ? (
              breakdown.items.map((item, idx) => (
                <div key={`${item.category}-${idx}`} className="flex items-center justify-between gap-2">
                  <div className="flex flex-col min-w-0">
                    <span className="font-body text-body-md text-on-surface-muted truncate">
                      {DEDUCTION_CATEGORY_LABELS[item.category] ?? item.rule_name}
                    </span>
                    <span className="font-body text-body-sm text-outline tabular-nums">
                      {item.minutes > 0
                        ? `${item.occurrences}x (${item.minutes} menit)`
                        : `${item.occurrences} hari`}
                    </span>
                  </div>
                  <span className="font-label text-label-lg text-on-error-bg tabular-nums shrink-0">
                    {formatRupiah(-Math.abs(item.amount))}
                  </span>
                </div>
              ))
            ) : (
              <div className="flex items-center justify-between gap-2">
                <span className="font-body text-body-md text-on-surface-muted">
                  Potongan Kehadiran (Telat/Alpha)
                </span>
                <span className="font-label text-label-lg text-on-error-bg tabular-nums shrink-0">
                  {formatRupiah(-Math.abs(autoDeductionAmount))}
                </span>
              </div>
            )}

            {manualAdjustment !== 0 && (
              <div className="p-2.5 rounded bg-warning-bg border border-warning/30 flex items-center justify-between gap-2">
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="font-label text-label-md text-on-surface-card">
                    Penyesuaian Manual / Kasbon
                  </span>
                  {deduction?.adjustment_note && (
                    <span className="font-body text-body-sm text-on-surface-muted truncate">
                      {deduction.adjustment_note}
                    </span>
                  )}
                  <Badge variant={manualAdjustment > 0 ? 'warning' : 'success'} className="self-start">
                    {manualAdjustment > 0 ? 'Potongan Tambahan' : 'Keringanan Potongan'}
                  </Badge>
                </div>
                <span className="font-label text-label-lg text-on-warning-bg tabular-nums shrink-0">
                  {formatRupiah(-manualAdjustment)}
                </span>
              </div>
            )}
          </div>

          <div className="pt-2.5 border-t border-border flex items-center justify-between gap-2">
            <span className="font-label text-label-md text-on-surface">Subtotal Potongan</span>
            <span className="font-title text-title-md text-on-error-bg tabular-nums">
              {formatRupiah(-totalDeduction)}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Bottom Action */}
      <Button
        variant="primary"
        size="lg"
        fullWidth
        disabled={!profile || isLoading}
        leftIcon={<Download className="w-4 h-4" />}
        onClick={handleDownloadPdf}
      >
        Unduh Slip Gaji (PDF)
      </Button>
    </div>
  );
}

export default PayslipLoansPage;
