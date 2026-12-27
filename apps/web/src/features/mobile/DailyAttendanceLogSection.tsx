import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarOff, ChevronLeft, ChevronRight, Clock, ShieldAlert } from 'lucide-react';
import { ATTENDANCE_STATUS_LABELS } from '@hris/shared';
import { Badge, Card, EmptyState, QueryErrorState, Select } from '@/components/ui';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import {
  normalizeAttendanceRecord,
  type BackendAttendanceDTO,
  type NormalizedAttendance,
} from '@/features/admin-ops/attendanceAdapter';
import { AttendanceDetailModal } from '@/features/mobile/AttendanceDetailModal';
import {
  computeMonthlyInsights,
  formatWorkDurationCompact,
} from '@/features/mobile/employeeDashboardMetrics';
import {
  formatMonthYear,
  formatShortDateId,
  formatTimeShort,
  getAttendanceBadgeVariant,
  getMonthDateRange,
  shiftMonthYear,
} from '@/features/mobile/formatters';
import { SignedAttendanceThumb } from '@/features/mobile/SignedStorageImage';

type LogFilter = 'all' | 'on_time' | 'late' | 'leave';

export interface DailyAttendanceLogSectionProps {
  timeZone: string;
  tzAbbr: string;
}

export function DailyAttendanceLogSection({
  timeZone,
  tzAbbr,
}: DailyAttendanceLogSectionProps) {
  const initialDate = useMemo(() => new Date(), []);
  const [period, setPeriod] = useState<{ month: number; year: number }>({
    month: initialDate.getMonth() + 1,
    year: initialDate.getFullYear(),
  });
  const [logFilter, setLogFilter] = useState<LogFilter>('all');
  const [selectedRecord, setSelectedRecord] = useState<NormalizedAttendance | null>(null);

  const { dateFrom, dateTo } = useMemo(
    () => getMonthDateRange(period.month, period.year),
    [period.month, period.year],
  );

  const {
    data: attendanceRows = [],
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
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
    staleTime: 60_000,
  });

  const attendances = useMemo(
    () =>
      attendanceRows.map((row) => ({
        ...normalizeAttendanceRecord(row),
        fine_amount_idr: row.fine_amount_idr ?? 0,
      })),
    [attendanceRows],
  );

  const insights = useMemo(() => computeMonthlyInsights(attendances), [attendances]);

  const filteredAttendances = useMemo(() => {
    if (logFilter === 'all') return attendances;
    if (logFilter === 'on_time') {
      return attendances.filter(
        (item) => item.status === 'present' && item.late_minutes === 0,
      );
    }
    if (logFilter === 'late') {
      return attendances.filter(
        (item) =>
          item.status === 'late' ||
          item.status === 'late_early_leave' ||
          item.late_minutes > 0,
      );
    }
    return attendances.filter(
      (item) =>
        item.status === 'leave' ||
        item.status === 'sick' ||
        item.status === 'permit' ||
        item.status === 'unpaid_leave',
    );
  }, [attendances, logFilter]);

  const isNextMonthDisabled =
    period.year > initialDate.getFullYear() ||
    (period.year === initialDate.getFullYear() && period.month >= initialDate.getMonth() + 1);

  return (
    <section
      id="riwayat-kehadiran-harian"
      aria-label="Riwayat Kehadiran Harian"
      className="flex flex-col gap-3 pt-3 mt-1 border-t border-border scroll-mt-20"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-title text-title-md text-on-surface">
            Riwayat Kehadiran Harian
          </h2>
          <p className="font-body text-[12px] text-outline">
            Ketuk baris untuk melihat detail jam, lokasi, dan foto selfie.
          </p>
        </div>
        <Badge variant="muted" size="sm" className="tabular-nums">
          {filteredAttendances.length} catatan
        </Badge>
      </div>

      {/* Month Selector + Status Filter (single row on both mobile & desktop) */}
      <div className="flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex-1 min-w-0 sm:flex-none sm:w-56 flex items-center justify-between bg-surface-card border border-border rounded px-2 py-1.5 shrink-0">
          <button
            type="button"
            aria-label="Bulan sebelumnya"
            data-testid="mobile-riwayat-month-prev"
            onClick={() => setPeriod((p) => shiftMonthYear(p.month, p.year, -1))}
            className="p-1.5 rounded text-on-surface-muted hover:bg-surface-muted transition-colors duration-150 shrink-0"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <span className="font-label text-label-md text-on-surface tabular-nums truncate px-1">
            {formatMonthYear(period.month, period.year)}
          </span>
          <button
            type="button"
            aria-label="Bulan berikutnya"
            data-testid="mobile-riwayat-month-next"
            disabled={isNextMonthDisabled}
            onClick={() => setPeriod((p) => shiftMonthYear(p.month, p.year, 1))}
            className="p-1.5 rounded text-on-surface-muted hover:bg-surface-muted transition-colors duration-150 disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mobile Status Select */}
        <div className="sm:hidden w-[150px] shrink-0">
          <Select
            aria-label="Filter status riwayat kehadiran"
            value={logFilter}
            onChange={(e) => setLogFilter(e.target.value as LogFilter)}
            options={[
              { value: 'all', label: `Semua (${attendances.length})` },
              { value: 'on_time', label: `Tepat (${insights.onTimeCount})` },
              { value: 'late', label: `Telat (${insights.lateCount})` },
              { value: 'leave', label: `Izin/Cuti (${insights.leaveOrPermitCount})` },
            ]}
          />
        </div>

        {/* Tablet/Desktop Filter Chips */}
        <div
          className="hidden sm:flex items-center gap-1.5 overflow-x-auto"
          role="tablist"
          aria-label="Filter riwayat kehadiran"
        >
          {(
            [
              { id: 'all', label: `Semua (${attendances.length})` },
              { id: 'on_time', label: `Tepat Waktu (${insights.onTimeCount})` },
              { id: 'late', label: `Terlambat (${insights.lateCount})` },
              { id: 'leave', label: `Izin/Cuti (${insights.leaveOrPermitCount})` },
            ] as const
          ).map((chip) => {
            const active = logFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setLogFilter(chip.id)}
                className={`px-3 py-1.5 rounded-full text-label-sm font-label whitespace-nowrap border ${
                  active
                    ? 'bg-primary text-on-primary border-primary'
                    : 'bg-surface-card text-on-surface-muted border-border hover:bg-surface-muted'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-2.5">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-16 rounded-md border border-border bg-surface-card animate-pulse"
            />
          ))}
        </div>
      ) : isError ? (
        <Card>
          <QueryErrorState
            title="Gagal memuat riwayat absensi"
            message={
              error instanceof ApiClientError
                ? error.message
                : 'Terjadi gangguan saat memuat riwayat kehadiran Anda.'
            }
            onRetry={() => void refetch()}
            isRetrying={isFetching}
          />
        </Card>
      ) : filteredAttendances.length === 0 ? (
        <Card>
          <EmptyState
            title="Belum Ada Catatan Absensi"
            description={
              logFilter === 'all'
                ? `Tidak ada log kehadiran pada ${formatMonthYear(period.month, period.year)}.`
                : 'Tidak ada catatan yang cocok dengan filter status ini.'
            }
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="divide-y divide-border">
            {filteredAttendances.map((item) => {
              const isAbsenceType =
                item.status === 'leave' ||
                item.status === 'sick' ||
                item.status === 'permit' ||
                item.status === 'unpaid_leave' ||
                item.status === 'holiday' ||
                item.status === 'off';

              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid="mobile-riwayat-item"
                  onClick={() => setSelectedRecord(item)}
                  className="w-full text-left bg-surface-card px-4 py-3 flex items-center justify-between gap-3 hover:bg-surface transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {item.clock_in_photo_path ? (
                      <SignedAttendanceThumb
                        path={item.clock_in_photo_path}
                        alt={`Selfie ${item.attendance_date}`}
                        className="w-10 h-10 rounded-full object-cover border border-border shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-surface-muted text-on-surface-muted flex items-center justify-center shrink-0">
                        {isAbsenceType ? (
                          <CalendarOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Clock className="w-4 h-4" aria-hidden="true" />
                        )}
                      </div>
                    )}

                    <div className="flex flex-col min-w-0 gap-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-label text-label-md text-on-surface-card">
                          {formatShortDateId(item.attendance_date)}
                        </span>
                        {item.work_mode && item.work_mode !== 'WFO' && (
                          <Badge variant="muted" size="sm">
                            {item.work_mode === 'BUSINESS_TRIP' ? 'Dinas Luar' : item.work_mode}
                          </Badge>
                        )}
                        {item.needs_review && (
                          <Badge
                            variant="warning"
                            size="sm"
                            icon={<ShieldAlert className="w-3 h-3" aria-hidden="true" />}
                            title="Ditandai untuk tinjauan HRD"
                          >
                            Tinjauan
                          </Badge>
                        )}
                      </div>
                      <span className="font-body text-body-sm text-outline tabular-nums truncate">
                        {item.clock_in_at
                          ? `${formatTimeShort(item.clock_in_at, timeZone)} — ${formatTimeShort(item.clock_out_at, timeZone)}${
                              item.work_duration_minutes && item.work_duration_minutes > 0
                                ? ` · ${formatWorkDurationCompact(item.work_duration_minutes)}`
                                : ''
                            }`
                          : item.notes ?? ATTENDANCE_STATUS_LABELS[item.status]}
                      </span>
                    </div>
                  </div>

                  <Badge variant={getAttendanceBadgeVariant(item.status)} className="shrink-0">
                    {item.status === 'late' && item.late_minutes > 0
                      ? `Terlambat ${item.late_minutes}m`
                      : ATTENDANCE_STATUS_LABELS[item.status]}
                  </Badge>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      <AttendanceDetailModal
        record={selectedRecord}
        timeZone={timeZone}
        tzAbbr={tzAbbr}
        onClose={() => setSelectedRecord(null)}
      />
    </section>
  );
}
