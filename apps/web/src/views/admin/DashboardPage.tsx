import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  FileText,
  Loader2,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  Users,
  WifiOff,
} from 'lucide-react';
import {
  DEFAULT_TIMEZONE,
  daysUntil,
  type Region,
} from '@hris/shared';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, StatCard, UserAvatar } from '@/components/ui';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import {
  formatRiskFlagDescription,
  formatRiskFlagLabel,
} from '@/features/admin-ops/attendanceAdapter';
import {
  formatAttendanceStatusLabel,
  formatDateShort,
  formatEmployeeIdentityCode,
  formatPositionLabel,
  formatShortShiftTime,
  formatTimeOnly,
  getLocalTodayIso,
} from '@/features/admin-ops/format';
import { SelfieInspectionModal } from '@/features/admin-ops/SelfieInspectionModal';
import {
  ATTENDANCE_STATUS_BADGE_VARIANT,
  type AttendanceWithRelations,
} from '@/features/admin-ops/types';
import { useDashboardData } from '@/features/admin-ops/useDashboardData';

export function DashboardPage() {
  const { regionId, regions, activeRegion, activeTimezone } = useRegionFilter();
  const [searchParams, setSearchParams] = useSearchParams();

  const todayDefault = useMemo(() => getLocalTodayIso(activeTimezone), [activeTimezone]);
  const selectedDate = searchParams.get('date') || todayDefault;

  const [inspectAttendance, setInspectAttendance] = useState<AttendanceWithRelations | null>(null);

  const regionsMap = useMemo(() => {
    const map = new Map<string, Region>();
    regions.forEach((r) => map.set(r.id, r));
    return map;
  }, [regions]);

  const updateUrlParam = (key: string, value: string | null) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) {
          next.set(key, value);
        } else {
          next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  };

  const {
    exportingType,
    isLoadingActiveEmployees,
    isLoadingAttendanceKpi,
    isLoadingAttendance,
    isLoadingPendingKpi,
    isLoadingPendingList,
    isLoadingContracts,
    isAnyLoading,
    isAnyFetching,
    isSlowLoading,
    hasError,
    isActiveEmployeesError,
    isAttendanceKpiError,
    isAttendanceError,
    isContractsError,
    isPendingKpiError,
    isPendingError,
    totalActiveEmployees,
    pendingRegistrationsList,
    pendingRegistrationsCount,
    liveAttendances,
    totalAttendanceToday,
    presentCount,
    lateCount,
    notYetCount,
    livePresentPct,
    outsideRadiusRows,
    summaryQueues,
    expiringEmployees,
    expiringTotal,
    handleRefreshAll,
    handleExport,
  } = useDashboardData({
    regionId,
    regionsMap,
    activeRegion,
    selectedDate,
    todayDefault,
  });

  const buildScopedLink = (path: string) =>
    regionId ? `${path}?region_id=${encodeURIComponent(regionId)}` : path;

  return (
    <div className="flex flex-col gap-6">
      {/* Toolbar Header matching Stitch D1 */}
      <div className="bg-surface-card border border-border rounded-md p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col">
          <h2 className="font-title text-title-lg text-on-surface-card">
            Ringkasan Kehadiran Harian
          </h2>
          <p className="font-body text-body-sm text-outline">
            {activeRegion ? `Wilayah ${activeRegion.name} (${activeTimezone})` : 'Semua Wilayah Operasional'} • Tanggal {formatDateShort(selectedDate)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Date Picker (?date=) */}
          <Input
            type="date"
            aria-label="Tanggal absensi"
            data-testid="admin-dashboard-date-input"
            leftIcon={<Calendar className="w-4 h-4" />}
            value={selectedDate}
            onChange={(e) => updateUrlParam('date', e.target.value || null)}
            className="tabular-nums font-label text-label-md"
            wrapperClassName="w-44"
          />

          <Button
            variant="secondary"
            size="md"
            data-testid="admin-dashboard-refresh-btn"
            loading={isAnyFetching}
            leftIcon={<RefreshCw className="w-4 h-4" />}
            onClick={handleRefreshAll}
          >
            {isAnyFetching ? 'Memuat...' : 'Muat Ulang'}
          </Button>

          <Button
            variant="secondary"
            size="md"
            data-testid="admin-dashboard-export-excel-btn"
            disabled={Boolean(exportingType)}
            loading={exportingType === 'excel'}
            leftIcon={<FileSpreadsheet className="w-4 h-4 text-on-success-bg" />}
            onClick={() => void handleExport('excel')}
          >
            Export Excel
          </Button>

          <Button
            variant="dark"
            size="md"
            data-testid="admin-dashboard-export-pdf-btn"
            disabled={Boolean(exportingType)}
            loading={exportingType === 'pdf'}
            leftIcon={<FileText className="w-4 h-4" />}
            onClick={() => void handleExport('pdf')}
          >
            Export PDF
          </Button>
        </div>
      </div>

      {isAnyLoading && (
        <div
          role="status"
          aria-live="polite"
          data-testid="admin-dashboard-loading-banner"
          className={`rounded-md border px-4 py-3 flex items-center justify-between gap-3 ${
            isSlowLoading
              ? 'border-warning/40 bg-warning-bg/60 text-on-warning-bg'
              : 'border-accent/25 bg-accent/5 text-on-surface'
          }`}
        >
          <div className="flex items-center gap-2.5 text-body-sm">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
            <span>
              {isSlowLoading
                ? 'Koneksi terasa lambat — masih berupaya memuat data dashboard dari server. Mohon tunggu sebentar...'
                : 'Sedang memuat ringkasan kehadiran dan data dashboard...'}
            </span>
          </div>
          {isSlowLoading && (
            <Button variant="secondary" size="sm" onClick={handleRefreshAll}>
              Coba Lagi
            </Button>
          )}
        </div>
      )}

      {!isAnyLoading && hasError && (
        <div
          role="alert"
          data-testid="admin-dashboard-error-banner"
          className="rounded-md border border-error/30 bg-error-bg/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-body-sm text-on-error-bg">
            <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              Sebagian data dashboard gagal dimuat karena gangguan koneksi atau server. Angka yang tampil mungkin belum lengkap.
            </span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
            onClick={handleRefreshAll}
          >
            Muat Ulang
          </Button>
        </div>
      )}

      {!isLoadingPendingKpi && pendingRegistrationsCount > 0 && (
        <div className="rounded-md border border-accent/30 bg-accent/5 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-body-sm text-on-surface">
            <UserCheck className="w-4 h-4 text-accent shrink-0" />
            <span>
              Terdapat <strong>{pendingRegistrationsCount}</strong> pendaftar karyawan baru menunggu verifikasi HRD.
            </span>
          </div>
          <Link
            to={`/admin/karyawan?tab=verification${regionId ? `&region_id=${encodeURIComponent(regionId)}` : ''}`}
            className="font-label text-label-md text-accent hover:underline shrink-0"
          >
            Verifikasi Sekarang →
          </Link>
        </div>
      )}

      {summaryQueues &&
        (summaryQueues.needs_review_count > 0 ||
          summaryQueues.pending_leave_requests > 0 ||
          summaryQueues.daily_reports_submitted_today > 0) && (
          <div className="flex flex-wrap items-center gap-2.5">
            {summaryQueues.needs_review_count > 0 && (
              <Link
                to={`/admin/rekap?needs_review=true${regionId ? `&region_id=${encodeURIComponent(regionId)}` : ''}`}
                className="inline-flex items-center gap-2 rounded-md border border-warning/40 bg-warning-bg px-3 py-2 font-label text-label-sm text-on-warning-bg hover:opacity-90 transition-opacity"
              >
                <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="tabular-nums">
                  {summaryQueues.needs_review_count} Absensi Perlu Tinjauan
                </span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </Link>
            )}
            {summaryQueues.pending_leave_requests > 0 && (
              <Link
                to={buildScopedLink('/admin/ess')}
                className="inline-flex items-center gap-2 rounded-md border border-accent/30 bg-accent-bg px-3 py-2 font-label text-label-sm text-on-accent-bg hover:opacity-90 transition-opacity"
              >
                <Calendar className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="tabular-nums">
                  {summaryQueues.pending_leave_requests} Pengajuan ESS Menunggu
                </span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </Link>
            )}
            <Link
              to={`/admin/laporan?date_from=${encodeURIComponent(selectedDate)}&date_to=${encodeURIComponent(selectedDate)}${regionId ? `&region_id=${encodeURIComponent(regionId)}` : ''}`}
              className="inline-flex items-center gap-2 rounded-md border border-border bg-surface-card px-3 py-2 font-label text-label-sm text-on-surface hover:bg-surface-muted transition-colors"
            >
              <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
              <span className="tabular-nums">
                {summaryQueues.daily_reports_submitted_today} Laporan Terkirim ({formatDateShort(selectedDate)})
              </span>
            </Link>
          </div>
        )}

      {/* Daily KPI Cards (5 balanced live metrics) */}
      <section aria-label="Indikator Kehadiran" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <StatCard
          label="Karyawan Aktif"
          value={isActiveEmployeesError ? '—' : totalActiveEmployees}
          loading={isLoadingActiveEmployees}
          icon={<Users className="w-4 h-4 text-accent" />}
        />
        <StatCard
          label="Hadir Hari Ini"
          value={isAttendanceKpiError ? '—' : presentCount}
          badge={isAttendanceKpiError ? undefined : livePresentPct}
          loading={isLoadingAttendanceKpi}
          tone="success"
          icon={<UserCheck className="w-4 h-4 text-success" />}
        />
        <StatCard
          label="Terlambat"
          value={isAttendanceKpiError ? '—' : lateCount}
          loading={isLoadingAttendanceKpi}
          tone={!isLoadingAttendanceKpi && lateCount > 0 ? 'warning' : 'default'}
          icon={<Clock className="w-4 h-4 text-warning" />}
        />
        <StatCard
          label="Belum Absen"
          value={isActiveEmployeesError || isAttendanceKpiError ? '—' : notYetCount}
          loading={isLoadingActiveEmployees || isLoadingAttendanceKpi}
          tone="default"
          icon={<Clock className="w-4 h-4 text-outline" />}
        />
        <StatCard
          label="Menunggu Verifikasi"
          value={isPendingKpiError ? '—' : pendingRegistrationsCount}
          loading={isLoadingPendingKpi}
          tone={!isLoadingPendingKpi && pendingRegistrationsCount > 0 ? 'warning' : 'default'}
          icon={<ShieldAlert className="w-4 h-4 text-warning" />}
        />
      </section>

      {/* Asymmetric 2-Column Content (65% / 35%) matching Stitch D1 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left (8 cols): Live Attendance Feed */}
        <Card className="lg:col-span-8 overflow-hidden">
          <CardHeader>
            <div className="flex flex-col">
              <CardTitle>Log Absensi Terbaru</CardTitle>
              <p className="font-body text-body-sm text-outline">
                {isLoadingAttendance
                  ? `Memuat aktivitas absensi tanggal ${formatDateShort(selectedDate)}...`
                  : isAttendanceError
                    ? 'Gagal memuat log absensi dari server.'
                    : `Menampilkan ${liveAttendances.length} dari ${totalAttendanceToday} aktivitas tanggal ${formatDateShort(selectedDate)}`}
              </p>
            </div>
            <Link
              to={buildScopedLink('/admin/rekap')}
              className="font-label text-label-md text-accent hover:underline shrink-0"
            >
              Lihat Semua Rekap →
            </Link>
          </CardHeader>

          <div className="overflow-x-auto">
            {isLoadingAttendance ? (
              <div className="p-4 flex flex-col gap-3" aria-busy="true" aria-label="Memuat log absensi">
                <div className="flex items-center gap-2 text-body-sm text-outline px-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" aria-hidden="true" />
                  <span>Mengambil data log absensi terbaru...</span>
                </div>
                {Array.from({ length: 5 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-4 rounded-md border border-border/60 px-3 py-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-8 h-8 rounded-full bg-surface-muted animate-pulse shrink-0" />
                      <div className="flex flex-col gap-1.5 flex-1 max-w-[200px]">
                        <div className="h-3.5 w-3/4 rounded bg-surface-muted animate-pulse" />
                        <div className="h-3 w-1/2 rounded bg-surface-muted/70 animate-pulse" />
                      </div>
                    </div>
                    <div className="hidden sm:block h-3.5 w-24 rounded bg-surface-muted/80 animate-pulse" />
                    <div className="h-3.5 w-20 rounded bg-surface-muted/80 animate-pulse" />
                    <div className="h-6 w-16 rounded-full bg-surface-muted animate-pulse" />
                  </div>
                ))}
              </div>
            ) : isAttendanceError ? (
              <div className="p-10 text-center flex flex-col items-center gap-2.5">
                <WifiOff className="w-8 h-8 text-error/70" />
                <p className="font-title text-title-md text-on-surface">Gagal memuat log absensi</p>
                <p className="font-body text-body-sm text-outline max-w-sm">
                  Koneksi ke server terputus atau terlalu lambat. Data belum dapat ditampilkan.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                  onClick={handleRefreshAll}
                >
                  Coba Muat Ulang
                </Button>
              </div>
            ) : liveAttendances.length === 0 ? (
              <div className="p-10 text-center flex flex-col items-center gap-2">
                <Clock className="w-8 h-8 text-outline/50" />
                <p className="font-title text-title-md text-on-surface">Belum ada aktivitas absensi</p>
                <p className="font-body text-body-sm text-outline">
                  Tidak ada catatan kehadiran untuk tanggal {formatDateShort(selectedDate)}.
                </p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead className="bg-[#EDF2F8]/80 border-b border-[#E6ECF2]">
                  <tr>
                    <th scope="col" className="px-3 py-3 font-label text-label-md text-on-surface-muted">
                      Karyawan
                    </th>
                    <th scope="col" className="px-3 py-3 font-label text-label-md text-on-surface-muted">
                      Satker & Lokasi
                    </th>
                    <th scope="col" className="px-3 py-3 font-label text-label-md text-on-surface-muted">
                      Shift
                    </th>
                    <th scope="col" className="px-3 py-3 font-label text-label-md text-on-surface-muted">
                      Jam Masuk — Pulang
                    </th>
                    <th scope="col" className="px-3 py-3 font-label text-label-md text-on-surface-muted">
                      Status
                    </th>
                    <th scope="col" className="px-3 py-3 font-label text-label-md text-on-surface-muted text-right">
                      Selfie
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {liveAttendances.map((row) => {
                    const reg = regionsMap.get(row.region_id);
                    const tz = reg?.timezone ?? DEFAULT_TIMEZONE;
                    const empName = row.employee?.full_name ?? 'Karyawan';
                    const hasPhoto = Boolean(row.clock_in_photo_path || row.clock_out_photo_path);

                    return (
                      <tr key={row.id} className="hover:bg-surface transition-colors">
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2.5">
                            <UserAvatar
                              src={row.employee?.avatar_url}
                              name={empName}
                              size="sm"
                              variant="muted"
                            />
                            <div className="flex flex-col min-w-0">
                              <span className="font-label text-label-md text-on-surface-card truncate">
                                {empName}
                              </span>
                              <span className="font-mono text-mono-sm text-outline tabular-nums">
                                {formatEmployeeIdentityCode(row.employee, '-')}
                                {row.employee?.position ? ` · ${formatPositionLabel(row.employee.position)}` : ''}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-col">
                            <span className="font-body text-body-sm text-on-surface-card">
                              {row.work_location?.name ?? 'Lokasi Fleksibel'}
                            </span>
                            <span className="font-body text-body-sm text-outline">
                              {reg?.name ?? '-'}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 font-body text-body-sm text-on-surface-muted tabular-nums">
                          {row.shift ? (
                            <span title={`${formatShortShiftTime(row.shift.start_time)} - ${formatShortShiftTime(row.shift.end_time)}`}>
                              {row.shift.name}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3 py-3 font-body text-body-sm text-on-surface-card tabular-nums whitespace-nowrap">
                          {formatTimeOnly(row.clock_in_at, tz)} — {formatTimeOnly(row.clock_out_at, tz)}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge variant={ATTENDANCE_STATUS_BADGE_VARIANT[row.status]}>
                              {formatAttendanceStatusLabel(row.status, row.late_minutes)}
                            </Badge>
                            {row.needs_review && (
                              <Badge
                                variant="warning"
                                icon={<ShieldAlert className="w-3 h-3" />}
                                title={
                                  (row.risk_flags ?? []).length > 0
                                    ? (row.risk_flags ?? []).map(formatRiskFlagDescription).join(' ')
                                    : 'Absensi ditandai perlu tinjauan HRD.'
                                }
                              >
                                Perlu Tinjauan
                              </Badge>
                            )}
                            {(row.risk_flags ?? [])
                              .filter((f) => f.trim().toUpperCase() === 'IMPOSSIBLE_TRAVEL')
                              .map((flag) => (
                                <Badge
                                  key={flag}
                                  variant="error"
                                  icon={<ShieldAlert className="w-3 h-3" />}
                                  title={formatRiskFlagDescription(flag)}
                                >
                                  {formatRiskFlagLabel(flag)}
                                </Badge>
                              ))}
                            {row.is_outside_radius && (
                              <Badge variant="error" title="Absen di luar radius geofence">
                                Luar Radius
                              </Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right">
                          {hasPhoto ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              leftIcon={<Camera className="w-3.5 h-3.5 text-accent" />}
                              onClick={() => setInspectAttendance(row)}
                            >
                              Lihat
                            </Button>
                          ) : (
                            <span className="font-body text-body-sm text-outline px-2">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </Card>

        {/* Right (4 cols): Quick Alerts */}
        <div className="lg:col-span-4 flex flex-col gap-5">
          {/* Outside Radius Alerts */}
          <Card>
            <CardContent className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-title text-title-md text-on-surface-card">
                  Absen di Luar Radius
                </h3>
                {isLoadingAttendance ? (
                  <span className="h-5 w-8 rounded-full bg-surface-muted animate-pulse" />
                ) : (
                  <Badge variant={outsideRadiusRows.length > 0 ? 'error' : 'muted'}>
                    {isAttendanceError ? '—' : outsideRadiusRows.length}
                  </Badge>
                )}
              </div>
              {isLoadingAttendance ? (
                <div className="flex flex-col gap-2.5" aria-busy="true">
                  <div className="h-10 rounded bg-surface-muted animate-pulse" />
                  <div className="h-10 rounded bg-surface-muted/70 animate-pulse" />
                </div>
              ) : isAttendanceError ? (
                <p className="font-body text-body-sm text-on-error-bg">
                  Gagal memuat data luar radius. Silakan muat ulang.
                </p>
              ) : outsideRadiusRows.length === 0 ? (
                <p className="font-body text-body-sm text-outline">
                  Tidak ada absensi di luar radius pada feed terbaru hari ini.
                </p>
              ) : (
                <div className="divide-y divide-border">
                  {outsideRadiusRows.slice(0, 4).map((row) => (
                    <div key={row.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="flex flex-col min-w-0">
                        <span className="font-label text-label-md text-on-surface-card truncate">
                          {row.employee?.full_name ?? 'Karyawan'}
                        </span>
                        <span className="font-body text-body-sm text-outline truncate">
                          {row.work_location?.name ?? '-'} •{' '}
                          {row.clock_in_distance_m !== null
                            ? `${Math.round(row.clock_in_distance_m)}m`
                            : 'Jarak tercatat'}
                        </span>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setInspectAttendance(row)}
                      >
                        Cek
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Expiring Contracts <= 30d */}
          <Card>
            <CardContent className="flex flex-col gap-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="font-title text-title-md text-on-surface-card">
                    Peringatan Kontrak Habis (≤ 30 Hari)
                  </h3>
                </div>
                <div className="flex items-center gap-1.5">
                  {isLoadingContracts ? (
                    <span className="h-5 w-8 rounded-full bg-surface-muted animate-pulse" />
                  ) : (
                    <Badge variant={expiringTotal > 0 ? 'warning' : 'muted'}>
                      {isContractsError ? '—' : expiringTotal}
                    </Badge>
                  )}
                  <AlertTriangle className="w-4 h-4 text-warning shrink-0" aria-hidden="true" />
                </div>
              </div>

              {isLoadingContracts ? (
                <div className="flex flex-col gap-2.5" aria-busy="true">
                  <div className="h-10 rounded bg-surface-muted animate-pulse" />
                  <div className="h-10 rounded bg-surface-muted/70 animate-pulse" />
                </div>
              ) : isContractsError ? (
                <p className="font-body text-body-sm text-on-error-bg">
                  Gagal memuat data kontrak karyawan. Silakan muat ulang.
                </p>
              ) : expiringEmployees.length === 0 ? (
                <p className="font-body text-body-sm text-outline">
                  Tidak ada kontrak karyawan yang berakhir dalam 30 hari ke depan.
                </p>
              ) : (
                <div className="divide-y divide-border">
                  {expiringEmployees.map((emp) => {
                    const remaining = emp.contract_end
                      ? daysUntil(emp.contract_end, todayDefault)
                      : 0;
                    const variant = remaining <= 7 ? 'error' : remaining <= 15 ? 'warning' : 'default';
                    return (
                      <div key={emp.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="flex flex-col min-w-0">
                          <span className="font-label text-label-md text-on-surface-card truncate">
                            {emp.full_name}
                          </span>
                          <span className="font-body text-body-sm text-outline truncate">
                            {formatPositionLabel(emp.position, 'Karyawan')} • {emp.satker?.name ?? emp.region?.name ?? '-'}
                          </span>
                        </div>
                        <Badge variant={variant}>{remaining} Hari</Badge>
                      </div>
                    );
                  })}
                </div>
              )}

              <Link
                to={buildScopedLink('/admin/karyawan')}
                className="font-label text-label-sm text-accent hover:underline self-end"
              >
                Kelola Kontrak Karyawan →
              </Link>
            </CardContent>
          </Card>

          {/* Verifikasi Pendaftar Baru */}
          <Card>
            <CardContent className="flex flex-col gap-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-title text-title-md text-on-surface-card">
                  Verifikasi Pendaftar Baru
                </h3>
                {isLoadingPendingList ? (
                  <span className="h-5 w-8 rounded-full bg-surface-muted animate-pulse" />
                ) : (
                  <Badge variant={pendingRegistrationsCount > 0 ? 'warning' : 'muted'}>
                    {isPendingError ? '—' : pendingRegistrationsCount}
                  </Badge>
                )}
              </div>

              {isLoadingPendingList ? (
                <div className="flex flex-col gap-2.5" aria-busy="true">
                  <div className="h-10 rounded bg-surface-muted animate-pulse" />
                  <div className="h-10 rounded bg-surface-muted/70 animate-pulse" />
                </div>
              ) : isPendingError ? (
                <p className="font-body text-body-sm text-on-error-bg">
                  Gagal memuat daftar pendaftar baru. Silakan muat ulang.
                </p>
              ) : pendingRegistrationsList.length === 0 ? (
                <div className="flex items-center gap-2 text-outline font-body text-body-sm">
                  <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                  <span>Tidak ada pendaftar karyawan baru yang menunggu persetujuan.</span>
                </div>
              ) : (
                <div className="flex flex-col divide-y divide-[#E6ECF2]">
                  {pendingRegistrationsList.map((emp) => (
                    <div key={emp.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="flex flex-col min-w-0">
                        <span className="font-label text-label-md text-on-surface-card truncate">
                          {emp.full_name}
                        </span>
                        <span className="font-body text-body-sm text-outline truncate">
                          {formatPositionLabel(emp.position, 'Karyawan')} • {emp.region?.name ?? '-'}
                        </span>
                      </div>
                      <Badge variant="warning">Pending</Badge>
                    </div>
                  ))}
                </div>
              )}

              <Link
                to={buildScopedLink('/admin/karyawan')}
                className="font-label text-label-sm text-accent hover:underline self-end inline-flex items-center gap-1"
              >
                Kelola Verifikasi Karyawan <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </CardContent>
          </Card>

          {/* Aksi Cepat */}
          <Card>
            <CardContent className="flex flex-col gap-3">
              <h3 className="font-title text-title-md text-on-surface-card">Aksi Cepat</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Link
                  to={buildScopedLink('/admin/wilayah')}
                  className="rounded border border-border bg-surface px-3 py-2.5 font-label text-label-md text-on-surface hover:border-accent/40 hover:bg-[#EDF2F8]/60 transition-colors flex items-center justify-between"
                >
                  <span>Kelola Satker & Map</span>
                  <ArrowRight className="w-3.5 h-3.5 text-outline" />
                </Link>
                <Link
                  to={buildScopedLink('/admin/rekap')}
                  className="rounded border border-border bg-surface px-3 py-2.5 font-label text-label-md text-on-surface hover:border-accent/40 hover:bg-[#EDF2F8]/60 transition-colors flex items-center justify-between"
                >
                  <span>Rekap Kehadiran</span>
                  <ArrowRight className="w-3.5 h-3.5 text-outline" />
                </Link>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Selfie Inspection Modal */}
      <SelfieInspectionModal
        attendance={inspectAttendance}
        regionsMap={regionsMap}
        onClose={() => setInspectAttendance(null)}
      />
    </div>
  );
}

export default DashboardPage;
