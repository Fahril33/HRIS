import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Calendar,
  Camera,
  Edit3,
  FileSpreadsheet,
  FileText,
  LayoutGrid,
  List,
  Plus,
  ShieldAlert,
} from 'lucide-react';
import {
  APP_CONSTANTS,
  ATTENDANCE_STATUSES,
  ATTENDANCE_STATUS_LABELS,
  DEFAULT_TIMEZONE,
  type AttendanceStatus,
  type Region,
} from '@hris/shared';
import { Badge, Button, Card, DataTable, Input, Select, useToast } from '@/components/ui';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import { AttendanceCorrectionModal } from '@/features/admin-ops/AttendanceCorrectionModal';
import {
  normalizeAttendanceRecord,
  toBackendAttendanceStatus,
  type BackendAttendanceDTO,
  type NormalizedAttendance,
} from '@/features/admin-ops/attendanceAdapter';
import {
  exportDailyAttendanceToExcel,
  exportDailyAttendanceToPdf,
  exportMonthlyMatrixToExcel,
  exportMonthlyMatrixToPdf,
  type MonthlyMatrixRow,
} from '@/features/admin-ops/exporters';
import {
  formatAttendanceStatusLabel,
  formatCurrencyIdr,
  formatDateShort,
  formatEmployeeIdentityCode,
  formatPositionLabel,
  formatTimeOnly,
  getLocalMonthYear,
  getLocalTodayIso,
  getMonthRange,
} from '@/features/admin-ops/format';
import { SelfieInspectionModal } from '@/features/admin-ops/SelfieInspectionModal';
import {
  ATTENDANCE_SHORT_CODE,
  ATTENDANCE_STATUS_BADGE_VARIANT,
  type AttendanceWithRelations,
  type EmployeeWithRelations,
  type WorkLocationWithRegion,
} from '@/features/admin-ops/types';

type ViewMode = 'daily' | 'monthly';

const MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

async function fetchAllAttendances(
  query: Record<string, string | undefined>,
  regionsMap?: Map<string, Region>,
  employeesMap?: Map<string, EmployeeWithRelations>,
): Promise<NormalizedAttendance[]> {
  const first = await apiClient.getPaginated<BackendAttendanceDTO[]>('/attendances', {
    query: { ...query, page: 1, limit: APP_CONSTANTS.MAX_PAGE_SIZE },
  });
  const combined = first.data.map((row) => normalizeAttendanceRecord(row, regionsMap, employeesMap));
  const totalPages = first.meta?.total_pages ?? 1;

  for (let p = 2; p <= totalPages && p <= 20; p++) {
    const next = await apiClient.getPaginated<BackendAttendanceDTO[]>('/attendances', {
      query: { ...query, page: p, limit: APP_CONSTANTS.MAX_PAGE_SIZE },
    });
    combined.push(...next.data.map((row) => normalizeAttendanceRecord(row, regionsMap, employeesMap)));
  }
  return combined;
}

async function fetchAllEmployees(query: Record<string, string | undefined>): Promise<EmployeeWithRelations[]> {
  const first = await apiClient.getPaginated<EmployeeWithRelations[]>('/employees', {
    query: { ...query, page: 1, limit: APP_CONSTANTS.MAX_PAGE_SIZE },
  });
  const combined = [...first.data];
  const totalPages = first.meta?.total_pages ?? 1;

  for (let p = 2; p <= totalPages && p <= 10; p++) {
    const next = await apiClient.getPaginated<EmployeeWithRelations[]>('/employees', {
      query: { ...query, page: p, limit: APP_CONSTANTS.MAX_PAGE_SIZE },
    });
    combined.push(...next.data);
  }
  return combined;
}

export function AttendanceRecapPage() {
  const toast = useToast();
  const { regionId, regions, activeRegion, activeTimezone } = useRegionFilter();

  const localToday = useMemo(() => getLocalTodayIso(activeTimezone), [activeTimezone]);
  const localMonthYear = useMemo(() => getLocalMonthYear(activeTimezone), [activeTimezone]);
  const [viewMode, setViewMode] = useState<ViewMode>('daily');

  // Shared filters
  const [siteFilter, setSiteFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<AttendanceStatus | ''>('');

  // Daily log filters + pagination
  const initialRange = getMonthRange(localMonthYear.year, localMonthYear.month);
  const [dateFrom, setDateFrom] = useState(initialRange.dateFrom);
  const [dateTo, setDateTo] = useState(localToday);
  const [page, setPage] = useState(1);

  // Monthly matrix selector
  const [selectedMonth, setSelectedMonth] = useState(localMonthYear.month);
  const [selectedYear, setSelectedYear] = useState(localMonthYear.year);
  const [showDayGrid, setShowDayGrid] = useState(true);

  // Modals
  const [inspectTarget, setInspectTarget] = useState<AttendanceWithRelations | null>(null);
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [correctionTarget, setCorrectionTarget] = useState<AttendanceWithRelations | null>(null);
  const [correctionPresetDate, setCorrectionPresetDate] = useState<string | undefined>(undefined);
  const [correctionPresetEmpId, setCorrectionPresetEmpId] = useState<string | undefined>(undefined);
  const [exportingType, setExportingType] = useState<'excel' | 'pdf' | null>(null);

  const regionsMap = useMemo(() => {
    const map = new Map<string, Region>();
    regions.forEach((r) => map.set(r.id, r));
    return map;
  }, [regions]);

  const monthRange = useMemo(
    () => getMonthRange(selectedYear, selectedMonth),
    [selectedYear, selectedMonth],
  );

  // Satkers dropdown
  const { data: sitesRes } = useQuery({
    queryKey: ['satkers', 'recap-filter', regionId],
    queryFn: () =>
      apiClient.getPaginated<WorkLocationWithRegion[]>('/satkers', {
        query: { limit: APP_CONSTANTS.MAX_PAGE_SIZE },
      }),
    staleTime: 60_000,
  });
  const sites = useMemo(() => {
    const allSites = sitesRes?.data ?? [];
    if (!regionId) return allSites;
    return allSites.filter((s) => s.id === regionId);
  }, [sitesRes?.data, regionId]);

  // Employees (role = EMPLOYEE only, exclude SUPER_ADMIN / HRD) for correction modal, identity lookup & monthly matrix
  const { data: rawEmployees = [], isLoading: isLoadingEmployees } = useQuery({
    queryKey: ['employees', 'recap-all', regionId, siteFilter],
    queryFn: () =>
      fetchAllEmployees({
        satker_id: siteFilter || regionId || undefined,
        account_status: 'ACTIVE',
        role: 'EMPLOYEE',
      }),
    staleTime: 60_000,
  });
  const employees = useMemo(
    () => rawEmployees.filter((emp) => !emp.role || emp.role.toUpperCase() === 'EMPLOYEE'),
    [rawEmployees],
  );
  const employeesMap = useMemo(() => {
    const map = new Map<string, EmployeeWithRelations>();
    employees.forEach((emp) => map.set(emp.id, emp));
    return map;
  }, [employees]);

  // Daily Log Paginated Query
  const { data: dailyRes, isLoading: isLoadingDaily } = useQuery({
    queryKey: ['attendances', 'daily-recap', regionId, siteFilter, statusFilter, dateFrom, dateTo, page],
    queryFn: () =>
      apiClient.getPaginated<BackendAttendanceDTO[]>('/attendances', {
        query: {
          satker_id: siteFilter || regionId || undefined,
          status: toBackendAttendanceStatus(statusFilter),
          start_date: dateFrom || undefined,
          end_date: dateTo || undefined,
          page,
          limit: APP_CONSTANTS.DEFAULT_PAGE_SIZE,
        },
      }),
    enabled: viewMode === 'daily',
  });
  const dailyRows = useMemo(
    () =>
      (dailyRes?.data ?? []).map((row) =>
        normalizeAttendanceRecord(row, regionsMap, employeesMap),
      ),
    [dailyRes?.data, regionsMap, employeesMap],
  );
  const dailyMeta = dailyRes?.meta;

  // Monthly Matrix Query (all attendances in selected month)
  const { data: rawMonthlyAttendances = [], isLoading: isLoadingMonthly } = useQuery({
    queryKey: ['attendances', 'monthly-matrix', regionId, siteFilter, statusFilter, monthRange.dateFrom, monthRange.dateTo],
    queryFn: () =>
      fetchAllAttendances(
        {
          satker_id: siteFilter || regionId || undefined,
          status: toBackendAttendanceStatus(statusFilter),
          start_date: monthRange.dateFrom,
          end_date: monthRange.dateTo,
        },
        regionsMap,
        employeesMap,
      ),
    enabled: viewMode === 'monthly',
  });
  const monthlyAttendances = useMemo(
    () =>
      rawMonthlyAttendances.map((row) => ({
        ...row,
        employee:
          row.employee && (row.employee.employee_code === '-' || !row.employee.employee_code)
            ? {
                ...row.employee,
                employee_code:
                  employeesMap.get(row.employee_id)?.nik ||
                  employeesMap.get(row.employee_id)?.employee_code ||
                  row.employee.employee_code,
              }
            : row.employee,
      })),
    [rawMonthlyAttendances, employeesMap],
  );

  // Build monthly matrix rows per employee
  interface ExtendedMatrixRow extends MonthlyMatrixRow {
    totalFineIdr: number;
  }

  const matrixRows = useMemo<ExtendedMatrixRow[]>(() => {
    const attByEmp = new Map<string, NormalizedAttendance[]>();
    for (const row of monthlyAttendances) {
      const list = attByEmp.get(row.employee_id) ?? [];
      list.push(row);
      attByEmp.set(row.employee_id, list);
    }

    return employees.map((emp) => {
      const rows = attByEmp.get(emp.id) ?? [];
      const byDay: Record<number, AttendanceWithRelations> = {};
      let present = 0;
      let late = 0;
      let leaveOrPermit = 0;
      let alpha = 0;
      let outsideRadius = 0;
      let totalFineIdr = 0;

      for (const att of rows) {
        const dayNum = Number(att.attendance_date.slice(8, 10));
        if (dayNum >= 1 && dayNum <= 31) {
          byDay[dayNum] = att;
        }
        if (att.is_outside_radius) outsideRadius += 1;
        totalFineIdr += att.fine_amount_idr ?? 0;

        switch (att.status) {
          case 'present':
          case 'early_leave':
            present += 1;
            break;
          case 'late':
          case 'late_early_leave':
            late += 1;
            break;
          case 'leave':
          case 'sick':
          case 'permit':
          case 'unpaid_leave':
            leaveOrPermit += 1;
            break;
          case 'alpha':
          case 'no_clock_out':
            alpha += 1;
            break;
        }
      }

      const workTotal = present + late + alpha;
      const attendanceRatePct =
        workTotal > 0 ? ((present + late) / workTotal) * 100 : rows.length > 0 ? 100 : 0;

      return {
        employee: emp,
        present,
        late,
        leaveOrPermit,
        alpha,
        outsideRadius,
        attendanceRatePct,
        totalFineIdr,
        byDay,
      };
    });
  }, [employees, monthlyAttendances]);

  const dailyColumns = useMemo<ColumnDef<NormalizedAttendance, unknown>[]>(
    () => [
      {
        id: 'employee',
        header: 'Karyawan',
        accessorFn: (row) => row.employee?.full_name ?? '',
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex flex-col min-w-[160px]">
              <span className="font-label text-label-md text-on-surface-card">
                {item.employee?.full_name ?? 'Karyawan'}
              </span>
              <span className="font-mono text-mono-sm text-outline tabular-nums">
                {formatEmployeeIdentityCode(item.employee, '-')}
                {item.employee?.position ? ` · ${formatPositionLabel(item.employee.position)}` : ''}
              </span>
            </div>
          );
        },
      },
      {
        id: 'date',
        header: 'Tanggal',
        accessorFn: (row) => row.attendance_date,
        cell: ({ row }) => (
          <span className="font-mono text-mono-sm text-on-surface whitespace-nowrap tabular-nums">
            {formatDateShort(row.original.attendance_date)}
          </span>
        ),
      },
      {
        id: 'site',
        header: 'Site & Wilayah',
        accessorFn: (row) => row.work_location?.name ?? '',
        cell: ({ row }) => {
          const item = row.original;
          const reg = regionsMap.get(item.region_id);
          return (
            <div className="flex flex-col">
              <span className="font-body text-body-sm text-on-surface-card">
                {item.work_location?.name ?? 'Fleksibel'}
              </span>
              <span className="font-body text-body-sm text-outline">
                {reg?.name ?? '-'}
              </span>
            </div>
          );
        },
      },
      {
        id: 'time',
        header: 'Masuk — Pulang',
        accessorFn: (row) => row.clock_in_at ?? '',
        cell: ({ row }) => {
          const item = row.original;
          const tz = regionsMap.get(item.region_id)?.timezone ?? DEFAULT_TIMEZONE;
          return (
            <div className="flex flex-col whitespace-nowrap">
              <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                {formatTimeOnly(item.clock_in_at, tz)} — {formatTimeOnly(item.clock_out_at, tz)}
              </span>
              {item.shift && (
                <span className="font-body text-body-sm text-outline">{item.shift.name}</span>
              )}
            </div>
          );
        },
      },
      {
        id: 'status',
        header: 'Status',
        accessorFn: (row) => row.status,
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex flex-wrap items-center gap-1">
              <Badge variant={ATTENDANCE_STATUS_BADGE_VARIANT[item.status]} dot>
                {formatAttendanceStatusLabel(item.status, item.late_minutes)}
              </Badge>
              {item.work_mode && item.work_mode !== 'WFO' && (
                <Badge variant="muted">
                  {item.work_mode === 'BUSINESS_TRIP' ? 'Dinas Luar' : item.work_mode}
                </Badge>
              )}
              {(item.fine_amount_idr ?? 0) > 0 && (
                <Badge variant="warning">
                  Denda {formatCurrencyIdr(item.fine_amount_idr)}
                </Badge>
              )}
              {item.is_outside_radius && (
                <Badge variant="error" icon={<ShieldAlert className="w-3 h-3" />}>
                  Luar Radius
                </Badge>
              )}
              {item.corrected_at && <Badge variant="accent">Dikoreksi</Badge>}
            </div>
          );
        },
      },
      {
        id: 'notes',
        header: 'Catatan',
        accessorFn: (row) => row.notes ?? '',
        cell: ({ row }) => (
          <span className="font-body text-body-sm text-on-surface-muted line-clamp-2 max-w-[200px]">
            {row.original.notes || '—'}
          </span>
        ),
      },
      {
        id: 'actions',
        header: 'Aksi',
        enableSorting: false,
        cell: ({ row }) => {
          const item = row.original;
          const hasPhoto = Boolean(item.clock_in_photo_path || item.clock_out_photo_path);
          return (
            <div className="flex items-center justify-end gap-1">
              {hasPhoto && (
                <Button
                  variant="ghost"
                  size="sm"
                  title="Inspeksi foto selfie"
                  leftIcon={<Camera className="w-3.5 h-3.5 text-accent" />}
                  onClick={() => setInspectTarget(item)}
                >
                  Selfie
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                onClick={() => {
                  setCorrectionTarget(item);
                  setCorrectionPresetDate(undefined);
                  setCorrectionPresetEmpId(undefined);
                  setCorrectionOpen(true);
                }}
              >
                Koreksi
              </Button>
            </div>
          );
        },
      },
    ],
    [regionsMap],
  );

  const handleExport = async (kind: 'excel' | 'pdf') => {
    setExportingType(kind);
    const regionLabel = activeRegion ? `${activeRegion.name} (${activeRegion.code})` : 'Semua Wilayah';

    try {
      if (viewMode === 'daily') {
        const allRows = await fetchAllAttendances(
          {
            satker_id: siteFilter || regionId || undefined,
            status: toBackendAttendanceStatus(statusFilter),
            start_date: dateFrom || undefined,
            end_date: dateTo || undefined,
          },
          regionsMap,
          employeesMap,
        );
        const meta = {
          title: 'Rekap Log Absensi Harian — AbsensiPro HRIS',
          regionLabel,
          periodLabel: `${formatDateShort(dateFrom)} s/d ${formatDateShort(dateTo)}`,
          regionsMap,
        };
        if (kind === 'excel') {
          await exportDailyAttendanceToExcel(allRows, meta, `rekap-harian-${dateFrom}-${dateTo}.xlsx`);
        } else {
          exportDailyAttendanceToPdf(allRows, meta, `rekap-harian-${dateFrom}-${dateTo}.pdf`);
        }
      } else {
        const periodLabel = `${MONTH_NAMES[selectedMonth - 1] ?? selectedMonth} ${selectedYear}`;
        const meta = {
          title: 'Rekap Matriks Absensi Bulanan — AbsensiPro HRIS',
          regionLabel,
          periodLabel,
          regionsMap,
        };
        const slug = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
        if (kind === 'excel') {
          await exportMonthlyMatrixToExcel(
            matrixRows,
            monthRange.daysInMonth,
            meta,
            `matriks-absensi-${slug}.xlsx`,
          );
        } else {
          exportMonthlyMatrixToPdf(matrixRows, meta, `matriks-absensi-${slug}.pdf`);
        }
      }
      toast.success(`Laporan ${kind.toUpperCase()} berhasil diunduh`);
    } catch (err) {
      toast.error('Export gagal', err instanceof ApiClientError ? err.message : 'Gagal mengekspor laporan');
    } finally {
      setExportingType(null);
    }
  };

  const dayNumbers = useMemo(
    () => Array.from({ length: monthRange.daysInMonth }, (_, i) => i + 1),
    [monthRange.daysInMonth],
  );

  return (
    <div className="flex flex-col gap-5">
      {/* Header Toolbar matching Stitch D7 */}
      <div className="bg-surface-card border border-border rounded-md p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div role="tablist" className="inline-flex bg-surface-muted p-1 rounded border border-border gap-1">
          <button
            type="button"
            role="tab"
            data-testid="admin-recap-tab-daily"
            aria-selected={viewMode === 'daily'}
            onClick={() => setViewMode('daily')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-sm font-label text-label-md transition-colors ${
              viewMode === 'daily'
                ? 'bg-surface-card text-on-surface-card shadow-sm'
                : 'text-on-surface-muted hover:text-on-surface'
            }`}
          >
            <List className="w-4 h-4" />
            <span>Log Harian</span>
          </button>
          <button
            type="button"
            role="tab"
            data-testid="admin-recap-tab-monthly"
            aria-selected={viewMode === 'monthly'}
            onClick={() => setViewMode('monthly')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-sm font-label text-label-md transition-colors ${
              viewMode === 'monthly'
                ? 'bg-surface-card text-on-surface-card shadow-sm'
                : 'text-on-surface-muted hover:text-on-surface'
            }`}
          >
            <LayoutGrid className="w-4 h-4" />
            <span>Matriks Bulanan</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="outline"
            size="md"
            data-testid="admin-recap-correction-btn"
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => {
              setCorrectionTarget(null);
              setCorrectionPresetDate(viewMode === 'daily' ? dateTo : monthRange.dateFrom);
              setCorrectionPresetEmpId(employees[0]?.id);
              setCorrectionOpen(true);
            }}
          >
            Koreksi Manual
          </Button>
          <Button
            variant="secondary"
            size="md"
            data-testid="admin-recap-export-excel-btn"
            loading={exportingType === 'excel'}
            leftIcon={<FileSpreadsheet className="w-4 h-4 text-on-success-bg" />}
            onClick={() => void handleExport('excel')}
          >
            Export Excel (.xlsx)
          </Button>
          <Button
            variant="dark"
            size="md"
            data-testid="admin-recap-export-pdf-btn"
            loading={exportingType === 'pdf'}
            leftIcon={<FileText className="w-4 h-4" />}
            onClick={() => void handleExport('pdf')}
          >
            Export PDF
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          {viewMode === 'daily' ? (
            <>
              <Input
                label="Dari Tanggal"
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
              />
              <Input
                label="Sampai Tanggal"
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
              />
            </>
          ) : (
            <>
              <Select
                label="Bulan"
                value={String(selectedMonth)}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                options={MONTH_NAMES.map((name, idx) => ({
                  value: String(idx + 1),
                  label: name,
                }))}
              />
              <Select
                label="Tahun"
                value={String(selectedYear)}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                options={[localMonthYear.year - 1, localMonthYear.year, localMonthYear.year + 1].map((y) => ({
                  value: String(y),
                  label: String(y),
                }))}
              />
            </>
          )}

          <Select
            label="Satker"
            value={siteFilter}
            onChange={(e) => {
              setSiteFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: '', label: `Semua Satker (${sites.length})` },
              ...sites.map((s) => ({ value: s.id, label: s.name })),
            ]}
          />

          <Select
            label="Filter Status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as AttendanceStatus | '');
              setPage(1);
            }}
            options={[
              { value: '', label: 'Semua Status' },
              ...ATTENDANCE_STATUSES.map((st) => ({
                value: st,
                label: ATTENDANCE_STATUS_LABELS[st],
              })),
            ]}
          />
        </div>
      </Card>

      {viewMode === 'daily' ? (
        <Card className="overflow-hidden">
          <DataTable
            columns={dailyColumns}
            data={dailyRows}
            isLoading={isLoadingDaily}
            pagination={dailyMeta}
            onPageChange={setPage}
            getRowId={(row) => row.id}
            emptyTitle="Tidak ada data absensi"
            emptyDescription="Tidak ditemukan log absensi untuk rentang tanggal dan filter yang dipilih."
          />
        </Card>
      ) : (
        /* Monthly Matrix View */
        <Card className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-accent" />
              <span className="font-title text-title-md text-on-surface-card">
                Matriks {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
              </span>
              <Badge variant="muted">{matrixRows.length} Karyawan</Badge>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 font-label text-label-sm text-on-surface cursor-pointer">
                <input
                  type="checkbox"
                  checked={showDayGrid}
                  onChange={(e) => setShowDayGrid(e.target.checked)}
                  className="rounded border-border text-accent focus:ring-accent"
                />
                <span>Tampilkan Grid Tanggal (1–{monthRange.daysInMonth})</span>
              </label>
            </div>
          </div>

          {showDayGrid && (
            <div className="px-5 py-2.5 bg-surface border-b border-border flex flex-wrap items-center gap-3 text-label-sm font-label text-on-surface-muted">
              <span>Legenda:</span>
              <span>H = Hadir</span>
              <span>T = Terlambat</span>
              <span>PC = Pulang Cepat</span>
              <span>A = Alpha</span>
              <span>C = Cuti</span>
              <span>S = Sakit</span>
              <span>I = Izin</span>
              <span>L = Libur</span>
              <span>O = Off</span>
              <span className="text-outline">(Klik sel tanggal untuk koreksi/inspeksi)</span>
            </div>
          )}

          {isLoadingMonthly || isLoadingEmployees ? (
            <div className="p-6 flex flex-col gap-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-12 rounded bg-surface-muted animate-pulse" />
              ))}
            </div>
          ) : matrixRows.length === 0 ? (
            <div className="p-10 text-center text-outline font-body text-body-sm">
              Tidak ada karyawan aktif untuk ditampilkan pada matriks bulan ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-muted border-b border-border">
                  <tr>
                    <th className="px-3 py-3 font-label text-label-md text-on-surface-muted sticky left-0 bg-surface-muted z-10 min-w-[190px]">
                      Karyawan
                    </th>
                    <th className="px-3 py-3 font-label text-label-md text-on-surface-muted">Site</th>
                    <th className="px-3 py-3 font-label text-label-md text-on-surface-muted text-right">Hadir</th>
                    <th className="px-3 py-3 font-label text-label-md text-on-surface-muted text-right">Telat</th>
                    <th className="px-3 py-3 font-label text-label-md text-on-surface-muted text-right">Izin/Cuti</th>
                    <th className="px-3 py-3 font-label text-label-md text-on-surface-muted text-right">Alpha</th>
                    <th className="px-3 py-3 font-label text-label-md text-on-surface-muted text-right">Denda</th>
                    <th className="px-3 py-3 font-label text-label-md text-on-surface-muted text-right">Kehadiran</th>
                    {showDayGrid &&
                      dayNumbers.map((d) => (
                        <th
                          key={d}
                          className="px-1.5 py-3 font-mono text-mono-sm text-center text-outline min-w-[32px]"
                        >
                          {d}
                        </th>
                      ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {matrixRows.map((item) => {
                    const rateVariant =
                      item.attendanceRatePct >= 95
                        ? 'success'
                        : item.attendanceRatePct >= 80
                          ? 'warning'
                          : 'error';

                    return (
                      <tr key={item.employee.id} className="hover:bg-surface">
                        <td className="px-3 py-3 sticky left-0 bg-surface-card z-10 border-r border-border">
                          <div className="flex flex-col">
                            <span className="font-label text-label-md text-on-surface-card truncate max-w-[180px]">
                              {item.employee.full_name}
                            </span>
                            <span className="font-mono text-mono-sm text-outline tabular-nums">
                              {formatEmployeeIdentityCode(item.employee, '-')}
                              {item.employee.position ? ` · ${formatPositionLabel(item.employee.position)}` : ''}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 font-body text-body-sm text-on-surface-muted whitespace-nowrap">
                          {item.employee.satker?.name ?? item.employee.work_location?.name ?? 'Fleksibel'}
                        </td>
                        <td className="px-3 py-3 font-body text-body-md text-on-success-bg text-right tabular-nums">
                          {item.present}
                        </td>
                        <td className="px-3 py-3 font-body text-body-md text-on-warning-bg text-right tabular-nums">
                          {item.late}
                        </td>
                        <td className="px-3 py-3 font-body text-body-md text-on-surface-card text-right tabular-nums">
                          {item.leaveOrPermit}
                        </td>
                        <td className="px-3 py-3 font-body text-body-md text-on-error-bg text-right tabular-nums">
                          {item.alpha}
                        </td>
                        <td className="px-3 py-3 font-mono text-mono-sm text-on-surface-muted text-right whitespace-nowrap tabular-nums">
                          {item.totalFineIdr > 0 ? formatCurrencyIdr(item.totalFineIdr) : '—'}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <Badge variant={rateVariant}>
                            {item.attendanceRatePct.toFixed(1).replace('.', ',')}%
                          </Badge>
                        </td>
                        {showDayGrid &&
                          dayNumbers.map((d) => {
                            const att = item.byDay[d];
                            const dateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                            const code = att ? ATTENDANCE_SHORT_CODE[att.status] : '·';
                            const cellColor = !att
                              ? 'text-outline/50 hover:bg-surface-muted'
                              : att.status === 'present'
                                ? 'bg-success-bg text-on-success-bg'
                                : att.status === 'late' || att.status === 'early_leave' || att.status === 'late_early_leave'
                                  ? 'bg-warning-bg text-on-warning-bg'
                                  : att.status === 'alpha' || att.status === 'no_clock_out'
                                    ? 'bg-error-bg text-on-error-bg'
                                    : 'bg-accent-bg text-on-accent-bg';

                            return (
                              <td key={d} className="p-1 text-center">
                                <button
                                  type="button"
                                  title={
                                    att
                                      ? `${item.employee.full_name} (${dateStr}): ${ATTENDANCE_STATUS_LABELS[att.status]}`
                                      : `Koreksi ${item.employee.full_name} (${dateStr})`
                                  }
                                  onClick={() => {
                                    setCorrectionTarget(att ?? null);
                                    setCorrectionPresetDate(dateStr);
                                    setCorrectionPresetEmpId(item.employee.id);
                                    setCorrectionOpen(true);
                                  }}
                                  className={`w-7 h-7 rounded-sm font-mono text-mono-sm inline-flex items-center justify-center transition-colors ${cellColor}`}
                                >
                                  {code}
                                </button>
                              </td>
                            );
                          })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Selfie Photo Inspection Modal */}
      <SelfieInspectionModal
        attendance={inspectTarget}
        regionsMap={regionsMap}
        onClose={() => setInspectTarget(null)}
      />

      {/* Manual Attendance Correction Modal */}
      <AttendanceCorrectionModal
        open={correctionOpen}
        attendance={correctionTarget}
        defaultDate={correctionPresetDate}
        defaultEmployeeId={correctionPresetEmpId}
        employees={employees}
        regionsMap={regionsMap}
        onClose={() => setCorrectionOpen(false)}
      />
    </div>
  );
}

export default AttendanceRecapPage;
