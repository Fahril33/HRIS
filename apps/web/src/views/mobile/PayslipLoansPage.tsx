import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { Payslip } from '@hris/shared';
import { Badge, Button, Card, CardContent, EmptyState, QueryErrorState, useToast } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { formatMonthYear, formatRupiah, shiftMonthYear } from '@/features/mobile/formatters';
import { extractManualNote } from '@/features/payroll/payrollHelpers';

export function PayslipLoansPage() {
  const { isAuthenticated } = useAuth();
  const toast = useToast();
  const initialDate = useMemo(() => new Date(), []);
  const [period, setPeriod] = useState<{ month: number; year: number }>({
    month: initialDate.getMonth() + 1,
    year: initialDate.getFullYear(),
  });
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  const {
    data: slips = [],
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['payslips', 'mobile', period.year, period.month],
    queryFn: () =>
      apiClient.get<Payslip[]>('/payslips', {
        query: {
          period_year: period.year,
          period_month: period.month,
          limit: 5,
        },
      }),
    enabled: isAuthenticated,
  });

  const slip = slips[0] ?? null;
  const grossPay = slip ? slip.base_salary_idr + slip.allowance_idr : 0;
  const totalDeduction = slip
    ? slip.late_deduction_idr +
      slip.absent_deduction_idr +
      slip.bpjs_kesehatan_employee_idr +
      slip.bpjs_tk_employee_idr +
      slip.other_deductions_idr
    : 0;
  const manualNote = slip ? extractManualNote(slip.breakdown_detail) : '';

  return (
    <div className="flex flex-col gap-3.5">
      {/* Contextual Slip Sub-Header & Period Selector */}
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
            data-testid="mobile-slip-prev"
            aria-label="Bulan sebelumnya"
            onClick={() => setPeriod((p) => shiftMonthYear(p.month, p.year, -1))}
            className="p-1 rounded-full hover:bg-white/10 transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="font-label text-label-sm px-1.5 tabular-nums whitespace-nowrap">
            {formatMonthYear(period.month, period.year)}
          </span>
          <button
            type="button"
            data-testid="mobile-slip-next"
            aria-label="Bulan berikutnya"
            disabled={
              period.year > new Date().getFullYear() ||
              (period.year === new Date().getFullYear() && period.month >= new Date().getMonth() + 1)
            }
            onClick={() => setPeriod((p) => shiftMonthYear(p.month, p.year, 1))}
            className="p-1 rounded-full hover:bg-white/10 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          <div className="h-32 rounded-md border border-border bg-surface-card animate-pulse" />
          <div className="h-44 rounded-md border border-border bg-surface-card animate-pulse" />
        </div>
      ) : isError ? (
        <Card>
          <QueryErrorState
            title="Gagal memuat slip gaji"
            message={
              error instanceof ApiClientError
                ? error.message
                : 'Terjadi gangguan saat mengambil data slip gaji Anda.'
            }
            onRetry={() => void refetch()}
            isRetrying={isFetching}
          />
        </Card>
      ) : !slip ? (
        <Card>
          <EmptyState
            icon={<FileText className="w-5 h-5" />}
            title="Slip Gaji Belum Terbit"
            description={`Slip gaji resmi untuk periode ${formatMonthYear(period.month, period.year)} belum diterbitkan oleh HRD.`}
          />
        </Card>
      ) : (
        <>
          {/* Take-Home Pay Hero Card */}
          <Card className="bg-primary text-on-primary border-primary">
            <CardContent className="p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-body text-body-sm text-on-primary/80">
                  Gaji Bersih Diterima
                </span>
                <Badge variant="success">Terbit</Badge>
              </div>
              <p
                data-testid="mobile-slip-net-salary"
                className="font-title text-2xl font-bold tabular-nums"
              >
                {formatRupiah(slip.net_salary_idr)}
              </p>
              <div className="flex items-center justify-between gap-2 text-body-sm text-on-primary/80 pt-2 border-t border-white/15">
                <span className="truncate">{slip.satker_name}</span>
                <span className="font-mono text-mono-sm tabular-nums shrink-0">
                  {slip.period_start_date} – {slip.period_end_date}
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Attendance Snapshot */}
          <Card>
            <CardContent className="p-3.5 grid grid-cols-5 gap-1.5 text-center">
              {[
                ['Hadir', slip.total_present_days],
                ['Telat', slip.total_late_count],
                ['Cuti', slip.total_leave_days],
                ['Sakit', slip.total_sick_days],
                ['Alpha', slip.total_absent_days],
              ].map(([label, val]) => (
                <div key={String(label)} className="rounded bg-surface-muted py-1.5 px-1">
                  <div className="font-body text-[11px] text-outline">{label}</div>
                  <div className="font-mono text-mono-sm font-semibold text-on-surface tabular-nums">
                    {val}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Earnings */}
          <Card>
            <CardContent className="p-4 flex flex-col gap-2.5 text-body-sm">
              <div className="flex items-center gap-2 font-label text-label-md text-on-surface">
                <TrendingUp className="w-4 h-4 text-success" aria-hidden="true" />
                <span>Pendapatan</span>
              </div>
              <div className="flex justify-between">
                <span className="text-outline">Gaji Pokok</span>
                <span className="font-mono tabular-nums">{formatRupiah(slip.base_salary_idr)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-outline">Tunjangan Tetap</span>
                <span className="font-mono tabular-nums">{formatRupiah(slip.allowance_idr)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-border font-label text-on-surface">
                <span>Total Pendapatan</span>
                <span className="font-mono tabular-nums">{formatRupiah(grossPay)}</span>
              </div>
            </CardContent>
          </Card>

          {/* Deductions */}
          <Card>
            <CardContent className="p-4 flex flex-col gap-2.5 text-body-sm">
              <div className="flex items-center gap-2 font-label text-label-md text-on-surface">
                <TrendingDown className="w-4 h-4 text-error" aria-hidden="true" />
                <span>Potongan</span>
              </div>
              <div className="flex justify-between">
                <span className="text-outline">Denda Keterlambatan</span>
                <span className="font-mono text-error tabular-nums">
                  -{formatRupiah(slip.late_deduction_idr)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-outline">Potongan Alpha</span>
                <span className="font-mono text-error tabular-nums">
                  -{formatRupiah(slip.absent_deduction_idr)}
                </span>
              </div>
              {slip.bpjs_kesehatan_employee_idr > 0 && (
                <div className="flex justify-between">
                  <span className="text-outline">BPJS Kesehatan</span>
                  <span className="font-mono text-error tabular-nums">
                    -{formatRupiah(slip.bpjs_kesehatan_employee_idr)}
                  </span>
                </div>
              )}
              {slip.bpjs_tk_employee_idr > 0 && (
                <div className="flex justify-between">
                  <span className="text-outline">BPJS Ketenagakerjaan</span>
                  <span className="font-mono text-error tabular-nums">
                    -{formatRupiah(slip.bpjs_tk_employee_idr)}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-outline">Potongan Lainnya</span>
                <span className="font-mono text-error tabular-nums">
                  -{formatRupiah(slip.other_deductions_idr)}
                </span>
              </div>
              {manualNote && (
                <div className="rounded bg-surface-muted px-2.5 py-1.5 text-on-surface-muted">
                  Catatan: {manualNote}
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-border font-label text-on-surface">
                <span>Total Potongan</span>
                <span className="font-mono text-error tabular-nums">
                  -{formatRupiah(totalDeduction)}
                </span>
              </div>
            </CardContent>
          </Card>

          {slip.bank_account_number && (
            <Card>
              <CardContent className="p-4 flex flex-col gap-1.5 text-body-sm">
                <span className="font-label text-label-md text-on-surface">Rekening Transfer</span>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-outline">Bank &amp; No. Rekening</span>
                  <span className="font-mono text-on-surface tabular-nums">
                    {slip.bank_name ? `${slip.bank_name} · ` : ''}
                    {slip.bank_account_number}
                  </span>
                </div>
                {slip.bank_account_name && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-outline">Atas Nama</span>
                    <span className="font-label text-on-surface">{slip.bank_account_name}</span>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <Button
            variant="primary"
            fullWidth
            data-testid="mobile-slip-download-btn"
            loading={isDownloadingPdf}
            leftIcon={<Download className="w-4 h-4" />}
            onClick={() => {
              if (isDownloadingPdf) return;
              void (async () => {
                setIsDownloadingPdf(true);
                try {
                  const {
                    downloadPayslipPdfV2,
                    resolveCompanyLogoDataUrl,
                    resolvePayslipSignatureDataUrl,
                  } = await import('@/features/payroll/payrollHelpers');
                  const [resolvedSig, logoDataUrl] = await Promise.all([
                    resolvePayslipSignatureDataUrl(slip),
                    resolveCompanyLogoDataUrl(),
                  ]);
                  downloadPayslipPdfV2(
                    {
                      ...slip,
                      signature_url: resolvedSig ?? slip.signature_url,
                      signer_signature_url: resolvedSig ?? slip.signer_signature_url,
                    },
                    { logoDataUrl },
                  );
                } catch (err) {
                  toast.error(
                    'Gagal mengunduh PDF',
                    err instanceof ApiClientError ? err.message : 'Gagal membuat PDF slip gaji.',
                  );
                } finally {
                  setIsDownloadingPdf(false);
                }
              })();
            }}
          >
            Unduh Slip Gaji (PDF)
          </Button>
        </>
      )}
    </div>
  );
}

export default PayslipLoansPage;
