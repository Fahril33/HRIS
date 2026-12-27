import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Award,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Flame,
  Trophy,
} from 'lucide-react';
import { DEFAULT_TIMEZONE, REGION_TIMEZONE_ABBR, type LeaveQuotaItem } from '@hris/shared';
import {
  Badge,
  Card,
  CardContent,
  QueryErrorState,
  RefreshButton,
} from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import {
  normalizeAttendanceRecord,
  type BackendAttendanceDTO,
  type NormalizedAttendance,
} from '@/features/admin-ops/attendanceAdapter';
import { formatPositionLabel, getLocalTodayIso } from '@/features/admin-ops/format';
import {
  LeaderboardDetailModal,
  type LeaderboardDetailTarget,
  type LeaderboardEntry,
  type LeaderboardMyRank,
  type LeaderboardRules,
} from '@/features/leaderboard/LeaderboardDetailModal';
import { AttendanceDetailModal } from '@/features/mobile/AttendanceDetailModal';
import { EmployeeHeroCard } from '@/features/mobile/EmployeeHeroCard';
import {
  computeMonthlyInsights,
  formatWorkDurationCompact,
} from '@/features/mobile/employeeDashboardMetrics';
import {
  formatMonthYear,
  formatRupiah,
  getMonthDateRange,
  shiftMonthYear,
} from '@/features/mobile/formatters';
import { MonthlyAttendanceCalendar } from '@/features/mobile/MonthlyAttendanceCalendar';
import type { AuthMeProfile } from '@/features/mobile/types';

interface TodayAttendanceV2 {
  satker: {
    id: string;
    name: string;
    timezone: string;
  } | null;
  active_shift: {
    id: string;
    name: string;
    start_time: string;
    end_time: string;
  } | null;
  is_holiday: boolean;
  holiday_name: string | null;
  attendance: BackendAttendanceDTO | null;
  can_clock_in: boolean;
  can_clock_out: boolean;
}

interface LeaderboardRankSnapshot {
  satker: { id: string; name: string } | null;
  rules: LeaderboardRules;
  entries: LeaderboardEntry[];
  my_rank: LeaderboardMyRank | null;
}

interface DailyReportLite {
  id: string;
  report_date: string;
  status: 'DRAFT' | 'SUBMITTED' | string;
}

type BackendMeProfile = AuthMeProfile & {
  avatar_url?: string | null;
  satker?: { id: string; code: string; name: string; timezone?: string } | null;
};

export function AttendanceHistoryPage() {
  const { user } = useAuth();
  const initialDate = useMemo(() => new Date(), []);
  const [period, setPeriod] = useState<{ month: number; year: number }>({
    month: initialDate.getMonth() + 1,
    year: initialDate.getFullYear(),
  });
  const [selectedRecord, setSelectedRecord] = useState<NormalizedAttendance | null>(null);
  const [leaderboardDetail, setLeaderboardDetail] = useState<LeaderboardDetailTarget | null>(null);

  const { data: profile } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => apiClient.get<BackendMeProfile>('/auth/me'),
    staleTime: 5 * 60 * 1000,
  });

  const { data: todayV2, isLoading: loadingToday } = useQuery({
    queryKey: ['attendances', 'today-v2'],
    queryFn: () => apiClient.get<TodayAttendanceV2>('/attendances/today'),
    staleTime: 60_000,
    retry: false,
  });

  const timeZone = (todayV2?.satker?.timezone ??
    profile?.satker?.timezone ??
    profile?.region?.timezone ??
    DEFAULT_TIMEZONE) as keyof typeof REGION_TIMEZONE_ABBR;
  const tzAbbr = REGION_TIMEZONE_ABBR[timeZone] ?? 'WIB';
  const todayIso = useMemo(() => getLocalTodayIso(timeZone), [timeZone]);

  const { dateFrom, dateTo } = useMemo(
    () => getMonthDateRange(period.month, period.year),
    [period.month, period.year],
  );
  const periodSlug = `${period.year}-${String(period.month).padStart(2, '0')}`;

  const {
    data: attendanceRows = [],
    isError: isErrorAttendances,
    error: attendancesError,
    refetch: refetchAttendances,
    isFetching: fetchingAttendances,
  } = useQuery({
    queryKey: ['attendances', 'history', period.year, period.month],
    queryFn: () =>
      apiClient.get<BackendAttendanceDTO[]>('/attendances', {
        query: {
          start_date: dateFrom,
          end_date: dateTo,
          limit: 100,
        },
      }),
  });

  const { data: leaderboardData, isLoading: loadingLeaderboard } = useQuery({
    queryKey: ['leaderboard', 'my-snapshot', periodSlug],
    queryFn: () =>
      apiClient.get<LeaderboardRankSnapshot>('/leaderboard', {
        query: { period: periodSlug, scope: 'satker', limit: 10 },
      }),
    staleTime: 2 * 60 * 1000,
    retry: false,
  });

  const { data: leaveQuotas = [] } = useQuery({
    queryKey: ['leave-requests', 'quota', period.year],
    queryFn: () =>
      apiClient.get<LeaveQuotaItem[]>('/leave-requests/quota', {
        query: { year: period.year },
      }),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const { data: recentReports = [] } = useQuery({
    queryKey: ['daily-reports', 'my-dashboard-check'],
    queryFn: () =>
      apiClient.get<DailyReportLite[]>('/daily-reports', {
        query: { page: 1, limit: 15 },
      }),
    staleTime: 2 * 60 * 1000,
    retry: false,
  });

  const attendances = useMemo(
    () =>
      attendanceRows.map((row) => ({
        ...normalizeAttendanceRecord(row),
        fine_amount_idr: row.fine_amount_idr ?? 0,
      })),
    [attendanceRows],
  );

  const todayAttendance = useMemo(
    () => (todayV2?.attendance ? normalizeAttendanceRecord(todayV2.attendance) : null),
    [todayV2?.attendance],
  );

  const insights = useMemo(() => computeMonthlyInsights(attendances), [attendances]);

  const totalRemainingLeave = useMemo(
    () => leaveQuotas.reduce((acc, q) => acc + Math.max(0, q.remaining_days), 0),
    [leaveQuotas],
  );

  const todayReport = useMemo(
    () => recentReports.find((r) => r.report_date.slice(0, 10) === todayIso) ?? null,
    [recentReports, todayIso],
  );

  const needsTodayReportNudge = Boolean(
    todayAttendance?.clock_in_at &&
    (!todayReport || todayReport.status.toUpperCase() !== 'SUBMITTED'),
  );

  const displayName = profile?.full_name ?? user?.full_name ?? 'Karyawan';
  const avatarUrl = profile?.avatar_url ?? user?.avatar_url ?? null;
  const satkerName =
    todayV2?.satker?.name ??
    profile?.satker?.name ??
    profile?.work_location?.name ??
    profile?.region?.name ??
    null;
  const positionLabel = formatPositionLabel(profile?.position, '');

  const onTimePct = insights.onTimeRatePct ?? 0;

  const isNextMonthDisabled =
    period.year > initialDate.getFullYear() ||
    (period.year === initialDate.getFullYear() && period.month >= initialDate.getMonth() + 1);

  return (
    <div className="flex flex-col gap-4 md:gap-5">
      {/* Row 1: Grounded Personal Status Banner */}
      <EmployeeHeroCard
        displayName={displayName}
        avatarUrl={avatarUrl}
        satkerName={satkerName}
        positionLabel={positionLabel || null}
        timeZone={timeZone}
        tzAbbr={tzAbbr}
        todayAttendance={todayAttendance}
        activeShift={todayV2?.active_shift ?? null}
        canClockIn={Boolean(todayV2?.can_clock_in)}
        canClockOut={Boolean(todayV2?.can_clock_out)}
        isHoliday={Boolean(todayV2?.is_holiday)}
        holidayName={todayV2?.holiday_name}
        isLoadingToday={loadingToday}
      />

      {/* Contextual Action Banner (only shown when today's report is still pending) */}
      {needsTodayReportNudge && (
        <Link
          to="/m/laporan"
          className="rounded-md border border-accent/30 bg-accent-bg/50 hover:bg-accent-bg px-4 py-3 flex items-center justify-between gap-3 transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <div className="flex items-center gap-3 min-w-0">
            <ClipboardList className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-label text-label-md text-on-accent-bg truncate">
                {todayReport
                  ? 'Laporan harian hari ini masih Draft'
                  : 'Laporan harian hari ini belum dibuat'}
              </p>
              <p className="font-body text-body-sm text-on-accent-bg/80 truncate">
                Kirim sebelum akhir hari untuk melengkapi kepatuhan harian.
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
        </Link>
      )}

      {/* Period Toolbar (flat, aligned with the content it governs) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-title text-title-md text-on-surface">
            Ringkasan Kinerja &amp; Kehadiran
          </h2>
          <p className="font-body text-body-sm text-outline">
            Periode {formatMonthYear(period.month, period.year)}
          </p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="flex-1 sm:flex-none sm:min-w-[210px] flex items-center justify-between bg-surface-card border border-border rounded px-2 py-1">
            <button
              type="button"
              aria-label="Bulan sebelumnya"
              data-testid="mobile-riwayat-month-prev"
              onClick={() => setPeriod((p) => shiftMonthYear(p.month, p.year, -1))}
              className="p-1.5 rounded text-on-surface-muted hover:bg-surface-muted transition-colors duration-150"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <span className="font-label text-label-md text-on-surface px-2 tabular-nums">
              {formatMonthYear(period.month, period.year)}
            </span>
            <button
              type="button"
              aria-label="Bulan berikutnya"
              data-testid="mobile-riwayat-month-next"
              disabled={isNextMonthDisabled}
              onClick={() => setPeriod((p) => shiftMonthYear(p.month, p.year, 1))}
              className="p-1.5 rounded text-on-surface-muted hover:bg-surface-muted transition-colors duration-150 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <RefreshButton group="attendance" label="Segarkan" />
        </div>
      </div>

      {isErrorAttendances && (
        <Card>
          <QueryErrorState
            title="Gagal memuat ringkasan absensi"
            message={
              attendancesError instanceof ApiClientError
                ? attendancesError.message
                : 'Terjadi gangguan saat memuat data kehadiran Anda.'
            }
            onRetry={() => void refetchAttendances()}
            isRetrying={fetchingAttendances}
          />
        </Card>
      )}

      {/* Row 2: Balanced 2-Column Performance Summary & Interactive Calendar */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-5 items-stretch">
        {/* Left: Discipline & Performance Summary (flat surface, divider-separated — zero nested bordered cards) */}
        <Card className="h-full">
          <CardContent className="p-4 h-full flex flex-col justify-between gap-4">
            {/* Primary Focal Metric: On-Time Rate */}
            <div className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-label text-label-md text-on-surface-muted">
                  Ketepatan Waktu
                </span>
                {insights.currentOnTimeStreak >= 2 && (
                  <Badge variant="success" size="sm" icon={<Flame className="w-3 h-3" />}>
                    {insights.currentOnTimeStreak} hari beruntun
                  </Badge>
                )}
              </div>

              <div className="flex items-baseline gap-2.5">
                <span className="font-headline text-headline-md-mobile text-on-surface-card tabular-nums">
                  {insights.onTimeRatePct === null ? '—' : `${onTimePct}%`}
                </span>
                <span className="font-body text-body-sm text-outline">
                  {insights.presentCount === 0
                    ? 'Belum ada catatan kehadiran'
                    : `${insights.onTimeCount} dari ${insights.presentCount} hari tepat waktu`}
                </span>
              </div>

              <div className="h-1.5 w-full rounded-full bg-surface-muted overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    onTimePct >= 90 ? 'bg-success' : onTimePct >= 75 ? 'bg-warning' : 'bg-accent'
                  }`}
                  style={{ width: `${insights.onTimeRatePct === null ? 0 : onTimePct}%` }}
                />
              </div>
            </div>

            {/* Key Metrics (tonal separation, no nested card borders) */}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 pt-3 border-t border-border">
              <div className="flex flex-col gap-0.5">
                <dt className="font-body text-body-sm text-outline">Hadir &amp; Jam Kerja</dt>
                <dd className="font-title text-title-md text-on-surface-card tabular-nums">
                  {insights.presentCount} hari{' '}
                  <span className="font-body text-body-sm text-outline font-normal">
                    ({formatWorkDurationCompact(insights.totalWorkMinutes)})
                  </span>
                </dd>
              </div>

              <div className="flex flex-col gap-0.5">
                <dt className="font-body text-body-sm text-outline">Terlambat</dt>
                <dd className="font-title text-title-md text-on-warning-bg tabular-nums">
                  {insights.lateCount} kali{' '}
                  <span className="font-body text-body-sm text-outline font-normal">
                    ({insights.lateMinutesTotal}m)
                  </span>
                </dd>
              </div>

              <div className="flex flex-col gap-0.5">
                <dt className="font-body text-body-sm text-outline">Izin / Cuti</dt>
                <dd className="font-title text-title-md text-on-surface-card tabular-nums">
                  {insights.leaveOrPermitCount} hari{' '}
                  {leaveQuotas.length > 0 && (
                    <Link
                      to="/m/ess"
                      className="font-body text-body-sm text-accent hover:underline font-normal"
                    >
                      · Sisa {totalRemainingLeave} hr
                    </Link>
                  )}
                </dd>
              </div>

              <div className="flex flex-col gap-0.5">
                <dt className="font-body text-body-sm text-outline">Estimasi Denda</dt>
                <dd
                  className={`font-title text-title-md tabular-nums ${
                    insights.fineTotalIdr > 0 ? 'text-on-error-bg' : 'text-on-success-bg'
                  }`}
                >
                  {formatRupiah(insights.fineTotalIdr)}
                </dd>
              </div>
            </dl>

            {/* Footer Links: My Rank & Daily Log */}
            <div className="pt-3 border-t border-border flex flex-col gap-2">
              {leaderboardData?.my_rank && (
                <div className="flex items-center justify-between gap-2 text-body-sm">
                  <span className="text-on-surface-muted truncate">
                    {leaderboardData.my_rank.is_eligible
                      ? `Peringkat Satker: #${leaderboardData.my_rank.rank ?? '—'} (Skor ${leaderboardData.my_rank.final_score.toFixed(1)})`
                      : `Syarat peringkat: ${leaderboardData.my_rank.metrics.present_days}/${leaderboardData.rules.min_present_days} hari hadir`}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setLeaderboardDetail({
                        ...leaderboardData.my_rank!,
                        is_self: true,
                      })
                    }
                    className="font-label text-label-sm text-accent hover:underline shrink-0"
                  >
                    Detail
                  </button>
                </div>
              )}

              <Link
                to="/m/absen#riwayat-kehadiran-harian"
                className="font-label text-label-sm text-accent hover:underline inline-flex items-center justify-between"
              >
                <span>Buka Riwayat Kehadiran Harian di halaman Absen</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </Link>
            </div>
          </CardContent>
        </Card>

        {/* Right: Interactive Monthly Calendar */}
        <MonthlyAttendanceCalendar
          year={period.year}
          month={period.month}
          todayIso={todayIso}
          byDay={insights.byDay}
          onSelectRecord={setSelectedRecord}
          className="h-full"
        />
      </div>

      {/* Row 3: Full-Width Leaderboard Kepatuhan Satker */}
      <Card className="overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Trophy className="w-4 h-4 text-warning shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="font-title text-title-sm text-on-surface-card truncate">
                Leaderboard Kepatuhan
              </h2>
              <p className="font-body text-body-sm text-outline truncate">
                {leaderboardData?.satker?.name
                  ? `${leaderboardData.satker.name} · ${formatMonthYear(period.month, period.year)}`
                  : `Satker Anda · ${formatMonthYear(period.month, period.year)}`}
              </p>
            </div>
          </div>
        </div>

        {loadingLeaderboard ? (
          <div className="p-4 flex flex-col gap-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-11 rounded bg-surface-muted animate-pulse" />
            ))}
          </div>
        ) : !leaderboardData || (leaderboardData.entries.length === 0 && !leaderboardData.my_rank) ? (
          <div className="p-6 text-center flex flex-col items-center gap-1.5">
            <Award className="w-6 h-6 text-outline/50" aria-hidden="true" />
            <p className="font-label text-label-md text-on-surface">
              Belum ada peringkat bulan ini
            </p>
            <p className="font-body text-body-sm text-outline">
              {leaderboardData?.rules
                ? `Minimal ${leaderboardData.rules.min_present_days} hari hadir untuk masuk papan peringkat.`
                : 'Peringkat tampil otomatis setelah ada karyawan yang memenuhi syarat hadir.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-muted/80 border-b border-border">
                <tr>
                  <th scope="col" className="w-20 px-4 py-2.5 font-label text-label-sm text-on-surface-muted">
                    Rank
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-2.5 font-label text-label-sm text-on-surface-muted"
                  >
                    Nama
                  </th>
                  <th scope="col" className="w-28 px-4 py-2.5 font-label text-label-sm text-on-surface-muted text-right">
                    Skor Akhir
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {leaderboardData.entries.map((entry) => {
                  const isSelf = entry.user_id === (leaderboardData.my_rank?.user_id ?? user?.id);
                  const openDetail = () =>
                    setLeaderboardDetail({
                      ...entry,
                      is_eligible: true,
                      is_self: isSelf,
                    });
                  return (
                    <tr
                      key={entry.user_id}
                      role="button"
                      tabIndex={0}
                      onClick={openDetail}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openDetail();
                        }
                      }}
                      className={
                        isSelf
                          ? 'cursor-pointer bg-warning-bg/70 hover:bg-warning-bg border-l-4 border-l-warning transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent'
                          : 'cursor-pointer hover:bg-surface transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent'
                      }
                    >
                      <td className="px-4 py-2.5 tabular-nums">
                        <Badge variant={entry.rank <= 3 ? 'warning' : 'muted'} size="sm">
                          #{entry.rank}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-label text-label-md text-on-surface-card truncate">
                            {entry.full_name}
                          </span>
                          {isSelf && (
                            <Badge variant="warning" size="sm" className="shrink-0">
                              Anda
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Badge variant="success" size="sm" className="tabular-nums">
                          {entry.final_score.toFixed(1)}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}

                {leaderboardData.my_rank &&
                  !leaderboardData.entries.some(
                    (entry) => entry.user_id === leaderboardData.my_rank?.user_id,
                  ) && (
                    <tr
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        setLeaderboardDetail({
                          ...leaderboardData.my_rank!,
                          is_self: true,
                        })
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setLeaderboardDetail({
                            ...leaderboardData.my_rank!,
                            is_self: true,
                          });
                        }
                      }}
                      className="cursor-pointer border-t-2 border-t-warning/40 bg-warning-bg/70 hover:bg-warning-bg border-l-4 border-l-warning transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                    >
                      <td className="px-4 py-2.5 tabular-nums">
                        <Badge variant="muted" size="sm">
                          {leaderboardData.my_rank.rank ? `#${leaderboardData.my_rank.rank}` : '—'}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-label text-label-md text-on-surface-card truncate">
                              {leaderboardData.my_rank.full_name}
                            </span>
                            <Badge variant="warning" size="sm" className="shrink-0">
                              Anda
                            </Badge>
                          </div>
                          {!leaderboardData.my_rank.is_eligible && (
                            <span className="font-body text-body-sm text-on-warning-bg">
                              Belum memenuhi min. {leaderboardData.rules.min_present_days} hari hadir
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Badge variant="muted" size="sm" className="tabular-nums">
                          {leaderboardData.my_rank.final_score.toFixed(1)}
                        </Badge>
                      </td>
                    </tr>
                  )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Leaderboard Detail Modal */}
      <LeaderboardDetailModal
        entry={leaderboardDetail}
        rules={leaderboardData?.rules}
        periodLabel={formatMonthYear(period.month, period.year)}
        onClose={() => setLeaderboardDetail(null)}
      />

      {/* Attendance Detail & Signed Selfie Modal (triggered from calendar dates) */}
      <AttendanceDetailModal
        record={selectedRecord}
        timeZone={timeZone}
        tzAbbr={tzAbbr}
        onClose={() => setSelectedRecord(null)}
      />
    </div>
  );
}

export default AttendanceHistoryPage;
