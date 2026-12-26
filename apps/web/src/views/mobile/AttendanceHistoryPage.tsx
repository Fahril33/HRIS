import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarOff, ChevronLeft, ChevronRight, Clock, MapPin } from 'lucide-react';
import { ATTENDANCE_STATUS_LABELS, DEFAULT_TIMEZONE, REGION_TIMEZONE_ABBR } from '@hris/shared';
import { Badge, Card, CardContent, EmptyState, Modal, QueryErrorState } from '@/components/ui';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import {
  normalizeAttendanceRecord,
  type BackendAttendanceDTO,
} from '@/features/admin-ops/attendanceAdapter';
import {
  formatMonthYear,
  formatRupiah,
  formatShortDateId,
  formatTimeShort,
  getAttendanceBadgeVariant,
  getMonthDateRange,
  shiftMonthYear,
} from '@/features/mobile/formatters';
import { SignedAttendanceThumb, useSignedStorageUrl } from '@/features/mobile/SignedStorageImage';
import type {
  AttendanceRecord,
  AuthMeProfile,
} from '@/features/mobile/types';

export function AttendanceHistoryPage() {
  const initialDate = useMemo(() => new Date(), []);
  const [period, setPeriod] = useState<{ month: number; year: number }>({
    month: initialDate.getMonth() + 1,
    year: initialDate.getFullYear(),
  });
  const [selectedRecord, setSelectedRecord] = useState<HistoryRecordItem | null>(null);

  const { data: profile } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => apiClient.get<AuthMeProfile>('/auth/me'),
    staleTime: 5 * 60 * 1000,
  });

  const timeZone =
    ((profile as (AuthMeProfile & { satker?: { timezone?: string } | null }) | undefined)?.satker
      ?.timezone as keyof typeof REGION_TIMEZONE_ABBR | undefined) ??
    profile?.region?.timezone ??
    DEFAULT_TIMEZONE;
  const tzAbbr = REGION_TIMEZONE_ABBR[timeZone] ?? 'WIB';
  const { dateFrom, dateTo } = useMemo(
    () => getMonthDateRange(period.month, period.year),
    [period.month, period.year],
  );

  const {
    data: attendanceRows = [],
    isLoading: loadingAttendances,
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

  const attendances = useMemo(
    () =>
      attendanceRows.map((row) => ({
        ...normalizeAttendanceRecord(row),
        fine_amount_idr: row.fine_amount_idr ?? 0,
      })),
    [attendanceRows],
  );
  type HistoryRecordItem = (typeof attendances)[number];

  const summary = useMemo(() => {
    let presentCount = 0;
    let lateCount = 0;
    let lateMinutesTotal = 0;
    let leaveOrPermitCount = 0;
    let fineTotalIdr = 0;

    for (const item of attendances) {
      if (
        item.status === 'present' ||
        item.status === 'late' ||
        item.status === 'early_leave' ||
        item.status === 'late_early_leave'
      ) {
        presentCount += 1;
      }
      if (item.status === 'late' || item.status === 'late_early_leave' || item.late_minutes > 0) {
        lateCount += 1;
        lateMinutesTotal += item.late_minutes;
      }
      if (
        item.status === 'leave' ||
        item.status === 'sick' ||
        item.status === 'permit' ||
        item.status === 'unpaid_leave'
      ) {
        leaveOrPermitCount += 1;
      }
      fineTotalIdr += item.fine_amount_idr ?? 0;
    }

    return { presentCount, lateCount, lateMinutesTotal, leaveOrPermitCount, fineTotalIdr };
  }, [attendances]);

  const { data: clockInPhoto } = useSignedStorageUrl(
    'attendance-photos',
    selectedRecord?.clock_in_photo_path,
    Boolean(selectedRecord?.clock_in_photo_path),
  );

  const { data: clockOutPhoto } = useSignedStorageUrl(
    'attendance-photos',
    selectedRecord?.clock_out_photo_path,
    Boolean(selectedRecord?.clock_out_photo_path),
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Month Selector */}
      <div className="flex items-center justify-between bg-surface-card border border-border rounded-full px-3 py-2 shadow-sm">
        <button
          type="button"
          aria-label="Bulan sebelumnya"
          data-testid="mobile-riwayat-month-prev"
          onClick={() => setPeriod((p) => shiftMonthYear(p.month, p.year, -1))}
          className="p-1.5 rounded-full text-on-surface-muted hover:bg-surface-muted transition-colors duration-state-change"
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
        </button>
        <span className="font-label text-label-lg text-on-surface">
          {formatMonthYear(period.month, period.year)}
        </span>
        <button
          type="button"
          aria-label="Bulan berikutnya"
          data-testid="mobile-riwayat-month-next"
          disabled={
            period.year > new Date().getFullYear() ||
            (period.year === new Date().getFullYear() && period.month >= new Date().getMonth() + 1)
          }
          onClick={() => setPeriod((p) => shiftMonthYear(p.month, p.year, 1))}
          className="p-1.5 rounded-full text-on-surface-muted hover:bg-surface-muted transition-colors duration-state-change disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Summary Grid (2x2 compact cards) */}
      <section aria-label="Ringkasan Kehadiran" className="grid grid-cols-2 gap-3 items-stretch">
        <Card>
          <CardContent className="p-3.5 flex flex-col justify-between gap-1">
            <span className="font-body text-body-sm text-outline">Hadir</span>
            <span className="font-headline text-headline-lg-mobile text-on-success-bg tabular-nums">
              {summary.presentCount}
            </span>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-3.5 flex flex-col justify-between gap-1">
            <span className="font-body text-body-sm text-outline">Terlambat</span>
            <span className="font-headline text-headline-lg-mobile text-on-warning-bg tabular-nums">
              {summary.lateCount}{' '}
              <span className="font-body text-body-sm text-outline">
                ({summary.lateMinutesTotal}m)
              </span>
            </span>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-3.5 flex flex-col justify-between gap-1">
            <span className="font-body text-body-sm text-outline">Izin / Cuti</span>
            <span className="font-headline text-headline-lg-mobile text-on-surface-card tabular-nums">
              {summary.leaveOrPermitCount}
            </span>
          </CardContent>
        </Card>

        <article className="bg-warning-bg border border-warning/40 rounded-md p-3.5 shadow-sm flex flex-col justify-between gap-1">
          <span className="font-body text-body-sm text-on-warning-bg">
            Estimasi Denda Telat
          </span>
          <span className="font-title text-title-lg text-on-error-bg tabular-nums">
            {formatRupiah(summary.fineTotalIdr)}
          </span>
        </article>
      </section>

      {/* Daily Attendance List */}
      <section aria-label="Daftar Absensi Harian" className="flex flex-col gap-2.5">
        <h2 className="font-title text-title-md text-on-surface">Log Kehadiran Harian</h2>

        {loadingAttendances ? (
          <div className="flex flex-col gap-2.5">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-16 rounded-md border border-border bg-surface-card animate-pulse"
              />
            ))}
          </div>
        ) : isErrorAttendances ? (
          <Card>
            <QueryErrorState
              title="Gagal memuat riwayat absensi"
              message={
                attendancesError instanceof ApiClientError
                  ? attendancesError.message
                  : 'Terjadi gangguan saat memuat riwayat kehadiran Anda.'
              }
              onRetry={() => void refetchAttendances()}
              isRetrying={fetchingAttendances}
            />
          </Card>
        ) : attendances.length === 0 ? (
          <Card>
            <EmptyState
              title="Belum Ada Catatan Absensi"
              description={`Tidak ada log kehadiran pada ${formatMonthYear(period.month, period.year)}.`}
            />
          </Card>
        ) : (
          attendances.map((item) => {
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
                className="w-full text-left bg-surface-card border border-border rounded-md p-3.5 shadow-sm flex items-center justify-between gap-3 hover:border-accent/40 transition-colors duration-state-change"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {item.clock_in_photo_path ? (
                    <SignedAttendanceThumb
                      path={item.clock_in_photo_path}
                      alt={`Selfie ${item.attendance_date}`}
                      className="w-10 h-10 rounded-full object-cover border border-border shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-accent-bg text-on-accent-bg flex items-center justify-center shrink-0">
                      {isAbsenceType ? (
                        <CalendarOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Clock className="w-4 h-4" aria-hidden="true" />
                      )}
                    </div>
                  )}

                  <div className="flex flex-col min-w-0">
                    <span className="font-label text-label-lg text-on-surface-card">
                      {formatShortDateId(item.attendance_date)}
                    </span>
                    <span className="font-body text-body-sm text-outline tabular-nums truncate">
                      {item.clock_in_at
                        ? `${formatTimeShort(item.clock_in_at, timeZone)} — ${formatTimeShort(item.clock_out_at, timeZone)}`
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
          })
        )}
      </section>

      {/* Attendance Detail & Signed Selfie Modal */}
      <Modal
        open={Boolean(selectedRecord)}
        onClose={() => setSelectedRecord(null)}
        title={
          selectedRecord
            ? `Detail Kehadiran — ${formatShortDateId(selectedRecord.attendance_date)}`
            : 'Detail Kehadiran'
        }
        size="md"
      >
        {selectedRecord && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant={getAttendanceBadgeVariant(selectedRecord.status)} size="md">
                  {selectedRecord.status === 'late' && selectedRecord.late_minutes > 0
                    ? `Terlambat ${selectedRecord.late_minutes}m`
                    : ATTENDANCE_STATUS_LABELS[selectedRecord.status]}
                </Badge>
                {selectedRecord.corrected_at && (
                  <Badge variant="accent" size="sm">
                    Hasil Koreksi Admin
                  </Badge>
                )}
              </div>
              {selectedRecord.is_outside_radius && (
                <Badge variant="warning" size="md">
                  Di Luar Radius
                </Badge>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 rounded border border-border bg-surface p-3 text-body-sm">
              <div>
                <span className="text-outline block">Jam Masuk</span>
                <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                  {formatTimeShort(selectedRecord.clock_in_at, timeZone)} {tzAbbr}
                </span>
              </div>
              <div>
                <span className="text-outline block">Jam Pulang</span>
                <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                  {formatTimeShort(selectedRecord.clock_out_at, timeZone)} {tzAbbr}
                </span>
              </div>
              {selectedRecord.shift?.name && (
                <div>
                  <span className="text-outline block">Shift</span>
                  <span className="font-label text-label-sm text-on-surface">
                    {selectedRecord.shift.name}
                  </span>
                </div>
              )}
              {(selectedRecord.fine_amount_idr ?? 0) > 0 && (
                <div>
                  <span className="text-outline block">Denda Keterlambatan</span>
                  <span className="font-mono text-mono-sm text-on-error-bg tabular-nums">
                    {formatRupiah(selectedRecord.fine_amount_idr ?? 0)}
                  </span>
                </div>
              )}
              {selectedRecord.work_location?.name && (
                <div className="col-span-2 flex items-center gap-1.5 text-on-surface-muted pt-1 border-t border-border">
                  <MapPin className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
                  <span>{selectedRecord.work_location.name}</span>
                  {selectedRecord.clock_in_distance_m !== null && (
                    <span className="font-mono text-mono-sm text-outline">
                      ({Math.round(selectedRecord.clock_in_distance_m)}m)
                    </span>
                  )}
                </div>
              )}
            </div>

            {(selectedRecord.clock_in_photo_path || selectedRecord.clock_out_photo_path) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {selectedRecord.clock_in_photo_path && (
                  <div className="flex flex-col gap-1.5">
                    <span className="font-label text-label-sm text-outline">Selfie Masuk</span>
                    {clockInPhoto?.signed_url ? (
                      <img
                        src={clockInPhoto.signed_url}
                        alt="Selfie absen masuk"
                        className="w-full rounded border border-border object-cover aspect-[4/3]"
                      />
                    ) : (
                      <div className="w-full aspect-[4/3] rounded border border-border bg-surface-muted animate-pulse" />
                    )}
                  </div>
                )}

                {selectedRecord.clock_out_photo_path && (
                  <div className="flex flex-col gap-1.5">
                    <span className="font-label text-label-sm text-outline">Selfie Pulang</span>
                    {clockOutPhoto?.signed_url ? (
                      <img
                        src={clockOutPhoto.signed_url}
                        alt="Selfie absen pulang"
                        className="w-full rounded border border-border object-cover aspect-[4/3]"
                      />
                    ) : (
                      <div className="w-full aspect-[4/3] rounded border border-border bg-surface-muted animate-pulse" />
                    )}
                  </div>
                )}
              </div>
            )}

            {selectedRecord.notes && (
              <div className="rounded border border-border px-3 py-2 text-body-sm">
                <span className="font-label text-label-sm text-outline block">Catatan</span>
                <p className="text-on-surface mt-0.5">{selectedRecord.notes}</p>
              </div>
            )}

            <p className="font-body text-body-sm text-outline border-t border-border pt-2">
              Data riwayat kehadiran bersifat hanya-baca. Jika ada ketidaksesuaian jam atau status, ajukan koreksi ke Admin HRD.
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default AttendanceHistoryPage;
