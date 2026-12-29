import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, PieChart, RefreshCw, WifiOff } from 'lucide-react';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@/components/ui';
import {
  normalizeAttendanceRecord,
  type BackendAttendanceDTO,
} from '@/features/admin-ops/attendanceAdapter';
import type { DashboardAttendanceSummaryDTO } from '@/features/admin-ops/useDashboardData';
import { fetchAllPages } from '@/features/admin-ops/pagination';
import type { AttendanceWithRelations } from '@/features/admin-ops/types';

export interface DashboardChartsPanelProps {
  regionId: string | null;
  selectedDate: string;
  summaryAttendance: DashboardAttendanceSummaryDTO | null;
  fallbackTotalActive: number;
  fallbackPresent: number;
  fallbackLate: number;
  fallbackNotYet: number;
  dailyAttendances: AttendanceWithRelations[];
  totalAttendanceToday?: number;
  isLoadingDaily: boolean;
  isDailyError?: boolean;
  onRetryDaily?: () => void;
}

const SHORT_DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TREND_MAX_PAGES = 20;

export function parseValidIsoDate(iso: string): string | null {
  if (!ISO_DATE_RE.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return iso;
}

export function shiftIsoDate(iso: string, deltaDays: number): string {
  const valid = parseValidIsoDate(iso);
  if (!valid) return iso;
  const [y, m, d] = valid.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function getDayParts(iso: string): { weekday: string; dayNum: string; full: string } {
  const valid = parseValidIsoDate(iso);
  if (!valid) return { weekday: '', dayNum: iso, full: iso };
  const [y, m, d] = valid.split('-').map(Number);
  if (!y || !m || !d) return { weekday: '', dayNum: iso, full: iso };
  const dt = new Date(Date.UTC(y, m - 1, d));
  const weekday = SHORT_DAYS[dt.getUTCDay()] ?? '';
  const dayNum = String(d);
  return { weekday, dayNum, full: `${weekday} ${dayNum}` };
}

function isLeaveStatus(status: AttendanceWithRelations['status']): boolean {
  return (
    status === 'leave' ||
    status === 'sick' ||
    status === 'permit' ||
    status === 'unpaid_leave'
  );
}

interface DonutSlice {
  label: string;
  value: number;
  color: string;
}

function AttendanceDonutChart({
  slices,
  total,
  centerValue,
  centerLabel,
  ariaLabel,
}: {
  slices: DonutSlice[];
  total: number;
  centerValue: string;
  centerLabel: string;
  ariaLabel: string;
}) {
  const size = 148;
  const strokeWidth = 18;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  let cumulative = 0;
  const rendered =
    total > 0
      ? slices
          .filter((s) => s.value > 0)
          .map((slice) => {
            const fraction = slice.value / total;
            const dash = fraction * circumference;
            const offset = -cumulative * circumference;
            cumulative += fraction;
            return { ...slice, dash, offset };
          })
      : [];

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={ariaLabel}
        className="-rotate-90"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#EDF2F8"
          strokeWidth={strokeWidth}
        />
        {rendered.map((seg) => (
          <circle
            key={seg.label}
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={seg.color}
            strokeWidth={strokeWidth}
            strokeDasharray={`${seg.dash} ${circumference}`}
            strokeDashoffset={seg.offset}
            strokeLinecap="butt"
          >
            <title>
              {seg.label}: {seg.value}
            </title>
          </circle>
        ))}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
        <span className="font-headline text-title-lg text-on-surface-card tabular-nums leading-tight">
          {centerValue}
        </span>
        <span className="font-body text-[11px] text-outline leading-tight mt-0.5">
          {centerLabel}
        </span>
      </div>
    </div>
  );
}

export function DashboardChartsPanel({
  regionId,
  selectedDate,
  summaryAttendance,
  fallbackTotalActive,
  fallbackPresent,
  fallbackLate,
  fallbackNotYet,
  dailyAttendances,
  totalAttendanceToday,
  isLoadingDaily,
  isDailyError = false,
  onRetryDaily,
}: DashboardChartsPanelProps) {
  const [selectedTrendDay, setSelectedTrendDay] = useState<string | null>(null);
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);

  const safeSelectedDate = useMemo(() => {
    const valid = parseValidIsoDate(selectedDate);
    if (valid) return valid;
    const now = new Date();
    return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;
  }, [selectedDate]);

  const trendStart = useMemo(() => shiftIsoDate(safeSelectedDate, -6), [safeSelectedDate]);
  const trendDates = useMemo(
    () => Array.from({ length: 7 }, (_, i) => shiftIsoDate(trendStart, i)),
    [trendStart],
  );

  const trendQuery = useQuery({
    queryKey: ['attendances', 'dashboard-trend-7d', regionId, trendStart, safeSelectedDate],
    queryFn: ({ signal }) =>
      fetchAllPages<BackendAttendanceDTO>(
        '/attendances',
        {
          satker_id: regionId ?? undefined,
          start_date: trendStart,
          end_date: safeSelectedDate,
        },
        { signal, maxPages: TREND_MAX_PAGES },
      ),
    staleTime: 60_000,
    retry: false,
  });

  const trendSeries = useMemo(() => {
    const bucket = new Map<string, { onTime: number; late: number; leave: number }>();
    for (const date of trendDates) {
      bucket.set(date, { onTime: 0, late: 0, leave: 0 });
    }
    const rows = trendQuery.data ?? [];
    for (const raw of rows) {
      const dateKey = raw.attendance_date?.slice(0, 10);
      const entry = dateKey ? bucket.get(dateKey) : undefined;
      if (!entry) continue;
      const item = normalizeAttendanceRecord(raw);
      if (isLeaveStatus(item.status)) {
        entry.leave += 1;
      } else if (
        item.status === 'late' ||
        item.status === 'late_early_leave' ||
        item.late_minutes > 0
      ) {
        entry.late += 1;
      } else if (item.status === 'present' || item.status === 'early_leave') {
        entry.onTime += 1;
      }
    }
    return trendDates.map((date) => {
      const counts = bucket.get(date) ?? { onTime: 0, late: 0, leave: 0 };
      const parts = getDayParts(date);
      return {
        date,
        weekday: parts.weekday,
        dayNum: parts.dayNum,
        label: parts.full,
        ...counts,
        total: counts.onTime + counts.late + counts.leave,
      };
    });
  }, [trendDates, trendQuery.data]);

  const maxTrendTotal = useMemo(
    () => Math.max(1, ...trendSeries.map((d) => d.total)),
    [trendSeries],
  );

  // Composition metrics (prefer Wave 6C server summary, fall back to full loaded daily sample)
  const onTimeCount = Math.max(
    0,
    summaryAttendance?.on_time ?? fallbackPresent - fallbackLate,
  );
  const lateCount = Math.max(0, summaryAttendance?.late ?? fallbackLate);
  const onLeaveCount = Math.max(
    0,
    summaryAttendance?.on_leave ??
      dailyAttendances.filter((r) => isLeaveStatus(r.status)).length,
  );
  const notYetCount = Math.max(
    0,
    summaryAttendance?.not_yet_clocked ?? fallbackNotYet,
  );
  const compositionSum = onTimeCount + lateCount + onLeaveCount + notYetCount;
  const totalActive = Math.max(
    0,
    summaryAttendance?.active_total ?? Math.max(fallbackTotalActive, compositionSum),
  );

  const clampedRate =
    totalActive > 0
      ? Math.min(100, Math.max(0, Math.round(((onTimeCount + lateCount) / totalActive) * 100)))
      : 0;
  const attendanceRate = `${clampedRate}%`;

  const isFallbackSampleTruncated =
    summaryAttendance === null &&
    typeof totalAttendanceToday === 'number' &&
    totalAttendanceToday > dailyAttendances.length;

  const compositionSlices: DonutSlice[] = [
    { label: 'Tepat Waktu', value: onTimeCount, color: '#1E7E5A' },
    { label: 'Terlambat', value: lateCount, color: '#B87A14' },
    { label: 'Cuti / Sakit', value: onLeaveCount, color: '#0B63CE' },
    { label: 'Belum Absen', value: notYetCount, color: '#CBD5E1' },
  ];

  // Work mode breakdown
  const wfoCount = Math.max(
    0,
    summaryAttendance?.wfo ??
      dailyAttendances.filter(
        (r) => Boolean(r.clock_in_at) && (!r.work_mode || r.work_mode === 'WFO'),
      ).length,
  );
  const wfhCount = Math.max(
    0,
    summaryAttendance?.wfh ??
      dailyAttendances.filter((r) => r.work_mode === 'WFH').length,
  );
  const businessTripCount = Math.max(
    0,
    summaryAttendance?.business_trip ??
      dailyAttendances.filter((r) => r.work_mode === 'BUSINESS_TRIP').length,
  );
  const modeSum = wfoCount + wfhCount + businessTripCount;
  const modeTotal = Math.max(1, modeSum);

  const workModes = [
    { label: 'WFO (Kantor / Site)', count: wfoCount, color: 'bg-accent' },
    { label: 'WFH (Rumah)', count: wfhCount, color: 'bg-success' },
    { label: 'Dinas Luar', count: businessTripCount, color: 'bg-warning' },
  ];

  const activeDayKey =
    hoveredDay ??
    (selectedTrendDay && trendDates.includes(selectedTrendDay)
      ? selectedTrendDay
      : safeSelectedDate);
  const activeTrendPoint = trendSeries.find((d) => d.date === activeDayKey) ?? null;

  const trendHasAnyData = trendSeries.some((d) => d.total > 0);
  const donutAriaLabel = `Komposisi kehadiran: ${onTimeCount} tepat waktu, ${lateCount} terlambat, ${onLeaveCount} cuti atau sakit, ${notYetCount} belum absen. Tingkat hadir ${attendanceRate}.`;

  return (
    <section
      aria-label="Visualisasi data kehadiran"
      className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch"
    >
      {/* Left (5 cols): Donut Composition + Work Modes */}
      <Card className="lg:col-span-5 flex flex-col">
        <CardHeader>
          <div className="flex items-center gap-2 min-w-0">
            <PieChart className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
            <CardTitle>Komposisi &amp; Mode Kerja</CardTitle>
          </div>
          <span className="font-mono text-[12px] text-outline tabular-nums shrink-0">
            {isDailyError ? '—' : `${totalActive} aktif`}
          </span>
        </CardHeader>
        <CardContent className="flex-1 flex flex-col justify-between gap-6">
          {isLoadingDaily ? (
            <div
              className="flex flex-col gap-4"
              aria-busy="true"
              aria-label="Memuat grafik komposisi kehadiran"
            >
              <div className="flex flex-col sm:flex-row items-center gap-4">
                <div className="w-[148px] h-[148px] rounded-full bg-surface-muted animate-pulse shrink-0" />
                <div className="flex-1 w-full flex flex-col gap-2.5">
                  <div className="h-4 w-full rounded bg-surface-muted animate-pulse" />
                  <div className="h-4 w-5/6 rounded bg-surface-muted animate-pulse" />
                  <div className="h-4 w-4/6 rounded bg-surface-muted animate-pulse" />
                  <div className="h-4 w-5/6 rounded bg-surface-muted animate-pulse" />
                </div>
              </div>
              <div className="pt-3 border-t border-border flex flex-col gap-2">
                <div className="h-3 w-40 rounded bg-surface-muted animate-pulse" />
                <div className="h-2 w-full rounded-full bg-surface-muted animate-pulse" />
                <div className="h-2 w-full rounded-full bg-surface-muted animate-pulse" />
                <div className="h-2 w-full rounded-full bg-surface-muted animate-pulse" />
              </div>
            </div>
          ) : isDailyError ? (
            <div
              role="alert"
              className="flex-1 min-h-[220px] rounded-md border border-error/25 bg-error-bg/50 px-4 py-6 flex flex-col items-center justify-center text-center gap-2.5"
            >
              <WifiOff className="w-6 h-6 text-error/80" aria-hidden="true" />
              <p className="font-label text-label-md text-on-error-bg">
                Gagal memuat komposisi kehadiran
              </p>
              <p className="font-body text-body-sm text-outline max-w-xs">
                Koneksi ke server bermasalah. Angka belum dapat ditampilkan dengan akurat.
              </p>
              {onRetryDaily && (
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                  onClick={onRetryDaily}
                >
                  Coba Lagi
                </Button>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row items-center gap-6 py-1">
                <AttendanceDonutChart
                  slices={compositionSlices}
                  total={Math.max(1, compositionSum)}
                  centerValue={attendanceRate}
                  centerLabel="Tingkat Hadir"
                  ariaLabel={donutAriaLabel}
                />
                <ul className="flex-1 w-full flex flex-col gap-2.5 text-body-sm">
                  {compositionSlices.map((item) => (
                    <li key={item.label} className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-on-surface-muted min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      <span className="font-mono text-[12px] font-medium text-on-surface-card tabular-nums shrink-0">
                        {item.value}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Work Mode Bars */}
              <div className="pt-5 border-t border-border flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-sm text-outline">
                    Distribusi Mode Kerja (Hari Aktif)
                  </span>
                  {isFallbackSampleTruncated && (
                    <span className="font-body text-[11px] text-warning">
                      Dari {dailyAttendances.length} sampel terbaru
                    </span>
                  )}
                </div>
                <div className="flex flex-col gap-3">
                  {workModes.map((mode) => {
                    const pct = modeSum > 0 ? Math.round((mode.count / modeTotal) * 100) : 0;
                    return (
                      <div key={mode.label} className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between text-[12px]">
                          <span className="text-on-surface-muted">{mode.label}</span>
                          <span className="font-mono text-on-surface-card tabular-nums">
                            {mode.count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-surface-muted overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${mode.color}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Right (7 cols): 7-Day Attendance Trend Stacked Bar Chart */}
      <Card className="lg:col-span-7 flex flex-col">
        <CardHeader className="flex-wrap gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <BarChart3 className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
            <CardTitle>Tren Kehadiran 7 Hari Terakhir</CardTitle>
          </div>
          <div className="flex flex-wrap items-center gap-3.5 font-body text-[12px] text-outline">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-success" aria-hidden="true" />
              Tepat Waktu
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-warning" aria-hidden="true" />
              Terlambat
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-accent" aria-hidden="true" />
              Cuti/Sakit
            </span>
          </div>
        </CardHeader>
        <CardContent className="flex-1 flex flex-col gap-5">
          {trendQuery.isError ? (
            <div
              role="alert"
              className="flex-1 min-h-[220px] rounded-md border border-error/25 bg-error-bg/50 px-4 py-6 flex flex-col items-center justify-center text-center gap-2.5"
            >
              <WifiOff className="w-6 h-6 text-error/80" aria-hidden="true" />
              <p className="font-label text-label-md text-on-error-bg">
                Gagal memuat tren kehadiran 7 hari
              </p>
              <p className="font-body text-body-sm text-outline max-w-sm">
                {trendQuery.error instanceof Error
                  ? trendQuery.error.message
                  : 'Koneksi ke server terputus atau data berubah saat dimuat.'}
              </p>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                onClick={() => void trendQuery.refetch()}
              >
                Muat Ulang Tren
              </Button>
            </div>
          ) : (
            <>
              <div
                aria-live="polite"
                className="rounded-md border border-border/70 bg-surface/70 px-3 py-2 font-body text-[12px] text-on-surface-muted tabular-nums"
              >
                {activeTrendPoint
                  ? `${activeTrendPoint.label}: ${activeTrendPoint.onTime} tepat waktu · ${activeTrendPoint.late} terlambat · ${activeTrendPoint.leave} cuti/sakit (total ${activeTrendPoint.total})`
                  : 'Arahkan kursor atau ketuk batang hari untuk melihat rincian.'}
              </div>

              <div className="flex-1 flex flex-col justify-end">
                {trendQuery.isLoading ? (
                  <div
                    className="grid grid-cols-7 gap-2 sm:gap-3 items-end h-52 pt-4 border-b border-border"
                    aria-busy="true"
                    aria-label="Memuat grafik tren kehadiran 7 hari"
                  >
                    {[42, 68, 55, 82, 74, 30, 50].map((pct, idx) => (
                      <div key={idx} className="h-full flex items-end justify-center">
                        <div
                          className="w-full max-w-[40px] rounded-t bg-surface-muted animate-pulse"
                          style={{ height: `${pct}%` }}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="relative">
                    {!trendHasAnyData && (
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <span className="rounded-md border border-border bg-surface-card/95 px-3 py-1.5 font-body text-[12px] text-outline">
                          Belum ada catatan kehadiran dalam 7 hari terakhir
                        </span>
                      </div>
                    )}
                    <div className="grid grid-cols-7 gap-1.5 sm:gap-3 items-end h-52 pt-4 border-b border-border">
                      {trendSeries.map((day) => {
                        const heightPct =
                          day.total > 0 ? Math.max(8, (day.total / maxTrendTotal) * 100) : 0;
                        const onTimePct = day.total > 0 ? (day.onTime / day.total) * 100 : 0;
                        const latePct = day.total > 0 ? (day.late / day.total) * 100 : 0;
                        const leavePct = day.total > 0 ? (day.leave / day.total) * 100 : 0;
                        const isActive = day.date === activeDayKey;

                        return (
                          <button
                            key={day.date}
                            type="button"
                            aria-pressed={isActive}
                            aria-label={`${day.label}: ${day.onTime} tepat waktu, ${day.late} terlambat, ${day.leave} cuti atau sakit`}
                            onMouseEnter={() => setHoveredDay(day.date)}
                            onMouseLeave={() => setHoveredDay(null)}
                            onFocus={() => setHoveredDay(day.date)}
                            onBlur={() => setHoveredDay(null)}
                            onClick={() =>
                              setSelectedTrendDay((prev) =>
                                prev === day.date ? null : day.date,
                              )
                            }
                            title={`${day.label}: ${day.onTime} tepat, ${day.late} telat, ${day.leave} cuti/sakit`}
                            className={`h-full pt-2 px-1 flex flex-col items-center justify-end gap-2 cursor-pointer group rounded-t-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                              isActive ? 'bg-surface/90' : 'hover:bg-surface/50'
                            }`}
                          >
                            <span
                              className={`font-mono text-[11px] tabular-nums leading-none ${
                                isActive ? 'text-accent font-semibold' : 'text-outline'
                              }`}
                            >
                              {day.total > 0 ? day.total : ''}
                            </span>
                            <div className="w-full max-w-[40px] flex-1 flex items-end justify-center">
                              {day.total > 0 ? (
                                <div
                                  style={{ height: `${heightPct}%` }}
                                  className={`w-full rounded-t overflow-hidden flex flex-col-reverse transition-opacity ${
                                    isActive
                                      ? 'opacity-100'
                                      : 'opacity-90 group-hover:opacity-100'
                                  }`}
                                >
                                  {day.onTime > 0 && (
                                    <div
                                      className="w-full bg-success"
                                      style={{ height: `${onTimePct}%` }}
                                    />
                                  )}
                                  {day.late > 0 && (
                                    <div
                                      className="w-full bg-warning"
                                      style={{ height: `${latePct}%` }}
                                    />
                                  )}
                                  {day.leave > 0 && (
                                    <div
                                      className="w-full bg-accent"
                                      style={{ height: `${leavePct}%` }}
                                    />
                                  )}
                                </div>
                              ) : (
                                <div
                                  className={`w-full h-1 rounded-full ${
                                    isActive ? 'bg-accent/50' : 'bg-surface-muted'
                                  }`}
                                />
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-7 gap-1.5 sm:gap-3 text-center pt-2.5">
                  {trendSeries.map((day) => {
                    const isActive = day.date === activeDayKey;
                    return (
                      <span
                        key={day.date}
                        className={`font-mono text-[11px] tabular-nums leading-tight ${
                          isActive ? 'text-accent font-semibold' : 'text-outline'
                        }`}
                      >
                        <span className="block sm:inline">{day.weekday}</span>
                        <span className="hidden sm:inline"> </span>
                        <span className="block sm:inline">{day.dayNum}</span>
                      </span>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
