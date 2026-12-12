import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  DEFAULT_TIMEZONE,
  daysUntil,
  type Region,
} from '@hris/shared';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, StatCard, useToast } from '@/components/ui';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import { exportDailyAttendanceToExcel, exportDailyAttendanceToPdf } from '@/features/admin-ops/exporters';
import {
  normalizeAttendanceRecord,
  type BackendAttendanceDTO,
} from '@/features/admin-ops/attendanceAdapter';
import {
  formatAttendanceStatusLabel,
  formatDateShort,
  formatEmployeeIdentityCode,
  formatPositionLabel,
  formatShortShiftTime,
  formatTimeOnly,
  getInitials,
  getLocalTodayIso,
} from '@/features/admin-ops/format';
import { SelfieInspectionModal } from '@/features/admin-ops/SelfieInspectionModal';
import {
  ATTENDANCE_STATUS_BADGE_VARIANT,
  type AttendanceWithRelations,
  type EmployeeWithRelations,
} from '@/features/admin-ops/types';

export function DashboardPage() {
  const toast = useToast();
  const { regionId, regions, activeRegion, activeTimezone } = useRegionFilter();
  const [searchParams, setSearchParams] = useSearchParams();

  const todayDefault = useMemo(() => getLocalTodayIso(activeTimezone), [activeTimezone]);
  const selectedDate = searchParams.get('date') || todayDefault;

  const [inspectAttendance, setInspectAttendance] = useState<AttendanceWithRelations | null>(null);
  const [exportingType, setExportingType] = useState<'excel' | 'pdf' | null>(null);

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

  // Active employees (role = EMPLOYEE only, exclude SUPER_ADMIN / HRD) for live KPI & identity lookup
  const {
    data: activeEmployeesRes,
    isLoading: isLoadingActiveEmployees,
    refetch: refetchActiveEmployees,
  } = useQuery({
    queryKey: ['employees', 'active-count', regionId],
    queryFn: () =>
      apiClient.getPaginated<EmployeeWithRelations[]>('/employees', {
        query: {
          satker_id: regionId ?? undefined,
          account_status: 'ACTIVE',
          role: 'EMPLOYEE',
          limit: 100,
        },
      }),
    staleTime: 60_000,
    retry: false,
  });
  const activeEmployeesList = useMemo(
    () =>
      (activeEmployeesRes?.data ?? []).filter(
        (emp) => !emp.role || emp.role.toUpperCase() === 'EMPLOYEE',
      ),
    [activeEmployeesRes?.data],
  );
  const employeesMap = useMemo(() => {
    const map = new Map<string, EmployeeWithRelations>();
    activeEmployeesList.forEach((emp) => map.set(emp.id, emp));
    return map;
  }, [activeEmployeesList]);
  const totalActiveEmployees = activeEmployeesRes?.meta?.total ?? activeEmployeesList.length;

  // Pending employee registrations (PENDING_APPROVAL)
  const {
    data: pendingRegistrationsRes,
    refetch: refetchPendingRegistrations,
  } = useQuery({
    queryKey: ['employees', 'pending-approval', regionId],
    queryFn: () =>
      apiClient.getPaginated<EmployeeWithRelations[]>('/employees', {
        query: { satker_id: regionId ?? undefined, account_status: 'PENDING_APPROVAL', limit: 5 },
      }),
    staleTime: 30_000,
    retry: false,
  });
  const pendingRegistrationsList = pendingRegistrationsRes?.data ?? [];
  const pendingRegistrationsCount =
    pendingRegistrationsRes?.meta?.total ?? pendingRegistrationsList.length;

  // Live attendance feed for selected date (using BE satker_id, start_date, end_date, limit)
  const {
    data: attendanceRes,
    isLoading: isLoadingAttendance,
    refetch: refetchAttendance,
  } = useQuery({
    queryKey: ['attendances', 'dashboard-feed', regionId, selectedDate],
    queryFn: () =>
      apiClient.getPaginated<BackendAttendanceDTO[]>('/attendances', {
        query: {
          satker_id: regionId ?? undefined,
          start_date: selectedDate,
          end_date: selectedDate,
          limit: 100,
        },
      }),
    refetchInterval: 30_000,
  });
  const allTodayAttendances = useMemo(
    () =>
      (attendanceRes?.data ?? []).map((row) =>
        normalizeAttendanceRecord(row, regionsMap, employeesMap),
      ),
    [attendanceRes?.data, regionsMap, employeesMap],
  );
  const liveAttendances = allTodayAttendances.slice(0, 20);
  const totalAttendanceToday = attendanceRes?.meta?.total ?? allTodayAttendances.length;

  const presentCount = useMemo(
    () =>
      allTodayAttendances.filter(
        (row) =>
          row.status === 'present' ||
          row.status === 'late' ||
          row.status === 'early_leave' ||
          row.status === 'late_early_leave',
      ).length,
    [allTodayAttendances],
  );
  const lateCount = useMemo(
    () =>
      allTodayAttendances.filter(
        (row) => row.status === 'late' || row.status === 'late_early_leave',
      ).length,
    [allTodayAttendances],
  );
  const notYetCount = Math.max(0, totalActiveEmployees - totalAttendanceToday);
  const livePresentPct =
    totalActiveEmployees > 0
      ? `${((presentCount / totalActiveEmployees) * 100).toFixed(1).replace('.', ',')}%`
      : undefined;

  // Outside-radius entries alert
  const outsideRadiusRows = useMemo(
    () => allTodayAttendances.filter((row) => row.is_outside_radius),
    [allTodayAttendances],
  );

  // Expiring contracts (<= 30 days, EMPLOYEE only)
  const expiringEmployees = useMemo(() => {
    return activeEmployeesList
      .filter((emp) => {
        if (!emp.contract_end) return false;
        const remaining = daysUntil(emp.contract_end, todayDefault);
        return remaining >= 0 && remaining <= 30;
      })
      .sort((a, b) => (a.contract_end ?? '').localeCompare(b.contract_end ?? ''))
      .slice(0, 6);
  }, [activeEmployeesList, todayDefault]);
  const isLoadingContracts = isLoadingActiveEmployees;
  const expiringTotal = expiringEmployees.length;

  const handleRefreshAll = () => {
    void Promise.all([
      refetchActiveEmployees(),
      refetchPendingRegistrations(),
      refetchAttendance(),
    ]);
    toast.info('Data dashboard diperbarui');
  };

  const handleExport = async (kind: 'excel' | 'pdf') => {
    setExportingType(kind);
    try {
      const first = await apiClient.getPaginated<BackendAttendanceDTO[]>('/attendances', {
        query: {
          satker_id: regionId ?? undefined,
          start_date: selectedDate,
          end_date: selectedDate,
          page: 1,
          limit: 100,
        },
      });
      const rows = first.data.map((row) => normalizeAttendanceRecord(row, regionsMap, employeesMap));
      const totalPages = first.meta?.total_pages ?? 1;
      for (let p = 2; p <= totalPages && p <= 10; p++) {
        const next = await apiClient.getPaginated<BackendAttendanceDTO[]>('/attendances', {
          query: {
            satker_id: regionId ?? undefined,
            start_date: selectedDate,
            end_date: selectedDate,
            page: p,
            limit: 100,
          },
        });
        rows.push(...next.data.map((row) => normalizeAttendanceRecord(row, regionsMap, employeesMap)));
      }
      const meta = {
        title: 'Ringkasan Kehadiran Harian — AbsensiPro HRIS',
        regionLabel: activeRegion ? `${activeRegion.name} (${activeRegion.code})` : 'Semua Wilayah',
        periodLabel: formatDateShort(selectedDate),
        regionsMap,
      };

      if (kind === 'excel') {
        await exportDailyAttendanceToExcel(rows, meta, `kehadiran-${selectedDate}.xlsx`);
      } else {
        exportDailyAttendanceToPdf(rows, meta, `kehadiran-${selectedDate}.pdf`);
      }
      toast.success(`Export ${kind.toUpperCase()} berhasil diunduh`);
    } catch (err) {
      toast.error('Export gagal', err instanceof ApiClientError ? err.message : 'Gagal mengekspor data');
    } finally {
      setExportingType(null);
    }
  };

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
          <label className="relative inline-flex items-center">
            <Calendar className="w-4 h-4 text-outline pointer-events-none absolute left-3" aria-hidden="true" />
            <input
              type="date"
              aria-label="Tanggal absensi"
              data-testid="admin-dashboard-date-input"
              value={selectedDate}
              onChange={(e) => updateUrlParam('date', e.target.value || null)}
              className="rounded border border-border bg-surface-card pl-9 pr-3 py-2 font-label text-label-md text-on-surface tabular-nums hover:bg-surface-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </label>

          <Button
            variant="secondary"
            size="md"
            data-testid="admin-dashboard-refresh-btn"
            leftIcon={<RefreshCw className="w-4 h-4" />}
            onClick={handleRefreshAll}
          >
            Muat Ulang
          </Button>

          <Button
            variant="secondary"
            size="md"
            data-testid="admin-dashboard-export-excel-btn"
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
            loading={exportingType === 'pdf'}
            leftIcon={<FileText className="w-4 h-4" />}
            onClick={() => void handleExport('pdf')}
          >
            Export PDF
          </Button>
        </div>
      </div>

      {pendingRegistrationsCount > 0 && (
        <div className="rounded-md border border-accent/30 bg-accent/5 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-body-sm text-on-surface">
            <UserCheck className="w-4 h-4 text-accent shrink-0" />
            <span>
              Terdapat <strong>{pendingRegistrationsCount}</strong> pendaftar karyawan baru menunggu verifikasi HRD.
            </span>
          </div>
          <Link to="/admin/karyawan" className="font-label text-label-md text-accent hover:underline shrink-0">
            Verifikasi Sekarang →
          </Link>
        </div>
      )}

      {/* Daily KPI Cards (5 balanced live metrics) */}
      <section aria-label="Indikator Kehadiran" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <StatCard
          label="Karyawan Aktif"
          value={isLoadingActiveEmployees ? '...' : totalActiveEmployees}
          icon={<Users className="w-4 h-4 text-accent" />}
        />
        <StatCard
          label="Hadir Hari Ini"
          value={isLoadingAttendance ? '...' : presentCount}
          badge={livePresentPct}
          tone="success"
          icon={<UserCheck className="w-4 h-4 text-success" />}
        />
        <StatCard
          label="Terlambat"
          value={isLoadingAttendance ? '...' : lateCount}
          tone={lateCount > 0 ? 'warning' : 'default'}
          icon={<Clock className="w-4 h-4 text-warning" />}
        />
        <StatCard
          label="Belum Absen"
          value={isLoadingActiveEmployees || isLoadingAttendance ? '...' : notYetCount}
          tone="default"
          icon={<Clock className="w-4 h-4 text-outline" />}
        />
        <StatCard
          label="Menunggu Verifikasi"
          value={pendingRegistrationsCount}
          tone={pendingRegistrationsCount > 0 ? 'warning' : 'default'}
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
                {`Menampilkan ${liveAttendances.length} dari ${totalAttendanceToday} aktivitas tanggal ${formatDateShort(selectedDate)}`}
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
              <div className="p-6 flex flex-col gap-3">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <div key={idx} className="h-12 rounded bg-surface-muted animate-pulse" />
                ))}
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
                            <div className="w-8 h-8 rounded-full bg-surface-muted text-on-surface-muted border border-border flex items-center justify-center font-label text-label-sm shrink-0">
                              {getInitials(empName)}
                            </div>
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
                <Badge variant={outsideRadiusRows.length > 0 ? 'error' : 'muted'}>
                  {outsideRadiusRows.length}
                </Badge>
              </div>
              {outsideRadiusRows.length === 0 ? (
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
                  <Badge variant={expiringTotal > 0 ? 'warning' : 'muted'}>{expiringTotal}</Badge>
                  <AlertTriangle className="w-4 h-4 text-warning shrink-0" aria-hidden="true" />
                </div>
              </div>

              {isLoadingContracts ? (
                <div className="h-24 rounded bg-surface-muted animate-pulse" />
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
                <Badge variant={pendingRegistrationsCount > 0 ? 'warning' : 'muted'}>
                  {pendingRegistrationsCount}
                </Badge>
              </div>

              {pendingRegistrationsList.length === 0 ? (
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
