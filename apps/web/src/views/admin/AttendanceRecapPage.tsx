import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Calendar,
  Camera,
  CameraOff,
  CheckCircle2,
  Edit3,
  FileSpreadsheet,
  FileText,
  LayoutGrid,
  List,
  Plus,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  ATTENDANCE_STATUSES,
  ATTENDANCE_STATUS_LABELS,
  DEFAULT_TIMEZONE,
  type AttendanceStatus,
  type Region,
} from '@hris/shared';
import { Badge, Button, Card, DataTable, Input, QueryErrorState, RefreshButton, Select, UserAvatar, useToast } from '@/components/ui';
import { ApiClientError } from '@/core/connection/apiClient';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import { AttendanceCorrectionPanel } from '@/features/admin-ops/AttendanceCorrectionPanel';
import {
  formatAttendanceReviewSummary,
  formatRiskFlagDescription,
  formatRiskFlagLabel,
  toBackendAttendanceStatus,
  type NormalizedAttendance,
} from '@/features/admin-ops/attendanceAdapter';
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
import { SignedAttendanceThumb } from '@/features/mobile/SignedStorageImage';
import {
  ATTENDANCE_SHORT_CODE,
  ATTENDANCE_STATUS_BADGE_VARIANT,
  type AttendanceWithRelations,
} from '@/features/admin-ops/types';
import {
  fetchAllAttendances,
  useAttendanceRecapData,
} from '@/features/admin-ops/useAttendanceRecapData';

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

export function AttendanceRecapPage() {
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const { regionId, regions, activeRegion, activeTimezone } = useRegionFilter();

  const localToday = useMemo(() => getLocalTodayIso(activeTimezone), [activeTimezone]);
  const localMonthYear = useMemo(() => getLocalMonthYear(activeTimezone), [activeTimezone]);
  const [viewMode, setViewMode] = useState<ViewMode>('daily');

  // Shared filters
  const [siteFilter, setSiteFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<AttendanceStatus | ''>('');
  const [reviewFilter, setReviewFilter] = useState<'all' | 'needs_review'>(() =>
    searchParams.get('needs_review') === 'true' ? 'needs_review' : 'all',
  );

  // Daily log filters + pagination
  const initialRange = getMonthRange(localMonthYear.year, localMonthYear.month);
  const [dateFrom, setDateFrom] = useState(initialRange.dateFrom);
  const [dateTo, setDateTo] = useState(localToday);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const trimmed = searchTerm.trim().slice(0, 100);
    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmed);
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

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

  // Reset local siteFilter & page whenever global Satker filter changes
  useEffect(() => {
    setSiteFilter('');
    setPage(1);
  }, [regionId]);

  const {
    sites,
    employees,
    employeesMap,
    isLoadingEmployees,
    dailyRows,
    dailyMeta,
    isLoadingDaily,
    isErrorDaily,
    dailyError,
    refetchDaily,
    isLoadingMonthly,
    refetchMonthly,
    matrixRows,
    monthlyExportReady,
    monthlyExportError,
  } = useAttendanceRecapData({
    viewMode,
    regionId,
    regionsMap,
    siteFilter,
    statusFilter,
    needsReviewOnly: reviewFilter === 'needs_review',
    search: debouncedSearch,
    dateFrom,
    dateTo,
    page,
    monthRange,
  });

  const dailyColumns = useMemo<ColumnDef<NormalizedAttendance, unknown>[]>(
    () => [
      {
        id: 'employee',
        header: 'Karyawan',
        accessorFn: (row) => row.employee?.full_name ?? '',
        cell: ({ row }) => {
          const item = row.original;
          const posLabel = item.employee?.position ? formatPositionLabel(item.employee.position) : '';
          return (
            <div className="flex flex-col min-w-[170px] max-w-[230px]">
              <span className="font-label text-label-md text-on-surface-card truncate">
                {item.employee?.full_name ?? 'Karyawan'}
              </span>
              <span className="font-mono text-[12px] text-outline tabular-nums truncate">
                {formatEmployeeIdentityCode(item.employee, '-')}
              </span>
              {posLabel && (
                <span className="font-body text-[12px] text-outline truncate">
                  {posLabel}
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'time',
        header: 'Tanggal & Jam',
        accessorFn: (row) => row.attendance_date,
        cell: ({ row }) => {
          const item = row.original;
          const tz = regionsMap.get(item.region_id)?.timezone ?? DEFAULT_TIMEZONE;
          return (
            <div className="flex flex-col whitespace-nowrap min-w-[130px]">
              <span className="font-label text-label-md text-on-surface-card tabular-nums">
                {formatDateShort(item.attendance_date)}
              </span>
              <span className="font-mono text-[12px] text-on-surface tabular-nums">
                {formatTimeOnly(item.clock_in_at, tz)} – {formatTimeOnly(item.clock_out_at, tz)}
              </span>
              {item.shift && (
                <span className="font-body text-[12px] text-outline truncate max-w-[160px]">
                  {item.shift.name}
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'site',
        header: 'Lokasi',
        accessorFn: (row) => row.work_location?.name ?? '',
        cell: ({ row }) => {
          const item = row.original;
          const reg = regionsMap.get(item.region_id);
          const siteName = item.work_location?.name || reg?.name || 'Fleksibel';
          const showRegion = Boolean(reg?.name && reg.name !== siteName);
          const modeLabel =
            item.work_mode === 'BUSINESS_TRIP'
              ? 'Dinas Luar'
              : item.work_mode && item.work_mode !== 'WFO'
                ? item.work_mode
                : null;
          return (
            <div className="flex flex-col min-w-[130px] max-w-[200px]">
              <span className="font-body text-body-sm text-on-surface-card truncate" title={siteName}>
                {siteName}
              </span>
              {(showRegion || modeLabel) && (
                <span className="font-body text-[12px] text-outline truncate">
                  {[modeLabel, showRegion ? reg?.name : null].filter(Boolean).join(' · ')}
                </span>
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
          const extraRiskFlags = (item.risk_flags ?? []).filter(
            (flag) => flag.trim().toUpperCase() !== 'BUSINESS_TRIP' || item.work_mode !== 'BUSINESS_TRIP',
          );
          const reviewTitle =
            (item.risk_flags ?? []).length > 0
              ? (item.risk_flags ?? []).map(formatRiskFlagDescription).join(' ')
              : 'Absensi ditandai perlu tinjauan HRD.';
          const hasSubBadges =
            item.needs_review ||
            (!item.needs_review && Boolean(item.reviewed_at)) ||
            extraRiskFlags.length > 0 ||
            (item.fine_amount_idr ?? 0) > 0 ||
            item.is_outside_radius ||
            Boolean(item.corrected_at);
          return (
            <div className="flex flex-col gap-1 min-w-[150px] max-w-[260px]">
              <div className="flex items-center gap-1.5">
                <Badge variant={ATTENDANCE_STATUS_BADGE_VARIANT[item.status]} size="sm" dot>
                  {formatAttendanceStatusLabel(item.status, item.late_minutes)}
                </Badge>
              </div>
              {hasSubBadges && (
                <div className="flex flex-wrap items-center gap-1">
                  {item.needs_review && (
                    <Badge
                      variant="warning"
                      size="sm"
                      icon={<ShieldAlert className="w-3 h-3" />}
                      title={reviewTitle}
                    >
                      Perlu Tinjauan
                    </Badge>
                  )}
                  {!item.needs_review && item.reviewed_at && (
                    <Badge
                      variant="success"
                      size="sm"
                      icon={<CheckCircle2 className="w-3 h-3" />}
                      title={item.review_note ?? 'Sudah ditinjau HRD'}
                    >
                      Ditinjau
                    </Badge>
                  )}
                  {extraRiskFlags.map((flag) => (
                    <Badge
                      key={flag}
                      size="sm"
                      variant={flag.trim().toUpperCase() === 'IMPOSSIBLE_TRAVEL' ? 'error' : 'warning'}
                      icon={<ShieldAlert className="w-3 h-3" />}
                      title={formatRiskFlagDescription(flag)}
                    >
                      {formatRiskFlagLabel(flag)}
                    </Badge>
                  ))}
                  {(item.fine_amount_idr ?? 0) > 0 && (
                    <Badge variant="warning" size="sm">
                      Denda {formatCurrencyIdr(item.fine_amount_idr)}
                    </Badge>
                  )}
                  {item.is_outside_radius && (
                    <Badge variant="error" size="sm" icon={<ShieldAlert className="w-3 h-3" />}>
                      Luar Radius
                    </Badge>
                  )}
                  {item.corrected_at && (
                    <Badge variant="accent" size="sm">
                      Dikoreksi
                    </Badge>
                  )}
                </div>
              )}
              {item.notes && (
                <span
                  className="font-body text-[12px] text-outline truncate"
                  title={item.notes}
                >
                  Catatan: {item.notes}
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'selfie',
        header: 'Selfie',
        enableSorting: false,
        cell: ({ row }) => {
          const item = row.original;
          const inPhoto = item.clock_in_photo_path;
          const outPhoto = item.clock_out_photo_path;
          if (!inPhoto && !outPhoto) {
            return <span className="font-body text-[12px] text-outline">—</span>;
          }
          return (
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              {inPhoto && (
                <button
                  type="button"
                  title="Lihat foto selfie masuk"
                  onClick={() => setInspectTarget(item)}
                  className="relative w-9 h-9 rounded overflow-hidden border border-border bg-surface-muted hover:border-accent transition-colors cursor-zoom-in shrink-0"
                >
                  <SignedAttendanceThumb
                    path={inPhoto}
                    alt={`Selfie masuk ${item.employee?.full_name ?? ''}`}
                    className="w-full h-full object-cover"
                  />
                  <span className="pointer-events-none absolute bottom-0 inset-x-0 bg-slate-900/70 text-white text-[9px] font-mono leading-tight text-center">
                    M
                  </span>
                </button>
              )}
              {outPhoto && (
                <button
                  type="button"
                  title="Lihat foto selfie pulang"
                  onClick={() => setInspectTarget(item)}
                  className="relative w-9 h-9 rounded overflow-hidden border border-border bg-surface-muted hover:border-accent transition-colors cursor-zoom-in shrink-0"
                >
                  <SignedAttendanceThumb
                    path={outPhoto}
                    alt={`Selfie pulang ${item.employee?.full_name ?? ''}`}
                    className="w-full h-full object-cover"
                  />
                  <span className="pointer-events-none absolute bottom-0 inset-x-0 bg-slate-900/70 text-white text-[9px] font-mono leading-tight text-center">
                    P
                  </span>
                </button>
              )}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: () => <div className="text-right">Aksi</div>,
        enableSorting: false,
        cell: ({ row }) => {
          const item = row.original;
          const hasPhoto = Boolean(item.clock_in_photo_path || item.clock_out_photo_path);
          return (
            <div className="flex items-center justify-end gap-1 whitespace-nowrap">
              <Button
                variant="ghost"
                size="sm"
                disabled={!hasPhoto}
                title={hasPhoto ? 'Inspeksi foto selfie & lokasi' : 'Tidak ada foto selfie'}
                aria-label={
                  hasPhoto
                    ? `Inspeksi selfie ${item.employee?.full_name ?? ''}`
                    : `Tidak ada foto selfie ${item.employee?.full_name ?? ''}`
                }
                className={hasPhoto ? 'px-2 hover:bg-accent-bg' : 'px-2 opacity-60'}
                onClick={() => setInspectTarget(item)}
              >
                {hasPhoto ? (
                  <Camera className="w-4 h-4 text-accent" aria-hidden="true" />
                ) : (
                  <CameraOff className="w-4 h-4 text-outline" aria-hidden="true" />
                )}
              </Button>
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
    if (exportingType) return;
    if (viewMode === 'monthly' && !monthlyExportReady) {
      toast.error('Data rekap belum siap', 'Tunggu sampai seluruh data berhasil dimuat.');
      return;
    }
    if (viewMode === 'daily' && (!dateFrom || !dateTo || dateFrom > dateTo)) {
      toast.error('Periode tidak valid', 'Periksa tanggal awal dan akhir.');
      return;
    }
    setExportingType(kind);
    const regionLabel = activeRegion ? `${activeRegion.name} (${activeRegion.code})` : 'Semua Wilayah';

    try {
      if (viewMode === 'daily') {
        const allRows = await fetchAllAttendances(
          {
            satker_id: siteFilter || regionId || undefined,
            status: toBackendAttendanceStatus(statusFilter),
            needs_review: reviewFilter === 'needs_review' ? 'true' : undefined,
            search: debouncedSearch || undefined,
            start_date: dateFrom || undefined,
            end_date: dateTo || undefined,
          },
          regionsMap,
          employeesMap,
        );
        const meta = {
          title: 'Rekap Log Absensi Harian — Yudha Nusantara HRIS',
          regionLabel,
          periodLabel: `${formatDateShort(dateFrom)} s/d ${formatDateShort(dateTo)}`,
          regionsMap,
        };
        const exporters = await import('@/features/admin-ops/exporters');
        if (kind === 'excel') {
          await exporters.exportDailyAttendanceToExcel(
            allRows,
            meta,
            `rekap-harian-${dateFrom}-${dateTo}.xlsx`,
          );
        } else {
          exporters.exportDailyAttendanceToPdf(
            allRows,
            meta,
            `rekap-harian-${dateFrom}-${dateTo}.pdf`,
          );
        }
      } else {
        const periodLabel = `${MONTH_NAMES[selectedMonth - 1] ?? selectedMonth} ${selectedYear}`;
        const meta = {
          title: 'Rekap Matriks Absensi Bulanan — Yudha Nusantara HRIS',
          regionLabel,
          periodLabel,
          regionsMap,
        };
        const slug = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
        const exporters = await import('@/features/admin-ops/exporters');
        if (kind === 'excel') {
          await exporters.exportMonthlyMatrixToExcel(
            matrixRows,
            monthRange.daysInMonth,
            meta,
            `matriks-absensi-${slug}.xlsx`,
          );
        } else {
          exporters.exportMonthlyMatrixToPdf(matrixRows, meta, `matriks-absensi-${slug}.pdf`, monthRange.daysInMonth);
        }
      }
      toast.success(`Laporan ${kind.toUpperCase()} berhasil diunduh`);
    } catch (err) {
      toast.error('Export gagal', err instanceof Error ? err.message : 'Gagal mengekspor laporan');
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
            onClick={() => {
              setViewMode('daily');
              setCorrectionOpen(false);
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-sm font-label text-label-md transition-colors ${
              viewMode === 'daily' && !correctionOpen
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
            onClick={() => {
              setViewMode('monthly');
              setCorrectionOpen(false);
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-sm font-label text-label-md transition-colors ${
              viewMode === 'monthly' && !correctionOpen
                ? 'bg-surface-card text-on-surface-card shadow-sm'
                : 'text-on-surface-muted hover:text-on-surface'
            }`}
          >
            <LayoutGrid className="w-4 h-4" />
            <span>Matriks Bulanan</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <RefreshButton group="attendance" data-testid="admin-recap-refresh-btn" />
          <Button
            variant={correctionOpen ? 'primary' : 'outline'}
            size="md"
            aria-pressed={correctionOpen}
            data-testid="admin-recap-correction-btn"
            leftIcon={correctionOpen ? undefined : <Plus className="w-4 h-4" />}
            rightIcon={correctionOpen ? <X className="w-4 h-4" /> : undefined}
            onClick={() => {
              if (correctionOpen) {
                setCorrectionOpen(false);
                return;
              }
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
            disabled={Boolean(exportingType) || (viewMode === 'monthly' && !monthlyExportReady)}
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
            disabled={Boolean(exportingType) || (viewMode === 'monthly' && !monthlyExportReady)}
            loading={exportingType === 'pdf'}
            leftIcon={<FileText className="w-4 h-4" />}
            onClick={() => void handleExport('pdf')}
          >
            Export PDF
          </Button>
        </div>
      </div>

      {correctionOpen ? (
        <AttendanceCorrectionPanel
          attendance={correctionTarget}
          defaultDate={correctionPresetDate}
          defaultEmployeeId={correctionPresetEmpId}
          employees={employees}
          regionsMap={regionsMap}
          onClose={() => setCorrectionOpen(false)}
        />
      ) : (
        <>
          {viewMode === 'monthly' && monthlyExportError && (
        <QueryErrorState
          variant="banner"
          title="Gagal memuat rekap bulanan"
          message="Data rekap gagal dimuat atau belum lengkap. Coba muat ulang untuk melanjutkan."
          onRetry={refetchMonthly}
        />
      )}

      {viewMode === 'monthly' && (statusFilter || reviewFilter === 'needs_review') && (
        <p className="text-sm text-outline">
          Filter status/tinjauan memilih karyawan yang memiliki catatan sesuai kriteria tersebut. Ringkasan dan persentase tetap dihitung dari seluruh catatan bulan ini.
        </p>
      )}

      {/* Filter Bar */}
      <Card className="p-4">
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 ${
            viewMode === 'daily' ? 'lg:grid-cols-3 xl:grid-cols-6' : 'lg:grid-cols-5'
          } gap-3 items-end`}
        >
          {viewMode === 'daily' ? (
            <>
              <Input
                label="Dari Tanggal"
                type="date"
                max={dateTo || undefined}
                value={dateFrom}
                onChange={(e) => {
                  const next = e.target.value;
                  setDateFrom(next);
                  if (dateTo && next && next > dateTo) setDateTo(next);
                  setPage(1);
                }}
              />
              <Input
                label="Sampai Tanggal"
                type="date"
                min={dateFrom || undefined}
                value={dateTo}
                onChange={(e) => {
                  const next = e.target.value;
                  setDateTo(next);
                  if (dateFrom && next && next < dateFrom) setDateFrom(next);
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
              ...ATTENDANCE_STATUSES.filter((st) => st !== 'holiday' && st !== 'off').map((st) => ({
                value: st,
                label: ATTENDANCE_STATUS_LABELS[st],
              })),
            ]}
          />

          <Select
            label="Filter Tinjauan"
            data-testid="admin-recap-review-filter"
            value={reviewFilter}
            onChange={(e) => {
              setReviewFilter(e.target.value as 'all' | 'needs_review');
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'Semua Catatan' },
              { value: 'needs_review', label: 'Perlu Tinjauan HRD' },
            ]}
          />

          {viewMode === 'daily' && (
            <Input
              label="Cari Karyawan"
              placeholder="Nama, kode, NIK, atau email..."
              maxLength={100}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              leftIcon={<Search className="w-4 h-4 text-outline" />}
            />
          )}
        </div>
      </Card>

      {viewMode === 'daily' ? (
        <Card className="overflow-hidden">
          <DataTable
            columns={dailyColumns}
            data={dailyRows}
            isLoading={isLoadingDaily}
            isError={isErrorDaily}
            errorTitle="Gagal memuat log absensi"
            errorMessage={
              dailyError instanceof ApiClientError
                ? dailyError.message
                : 'Terjadi gangguan saat memuat data absensi harian.'
            }
            onRetry={() => void refetchDaily()}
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
          ) : monthlyExportError && matrixRows.length === 0 ? (
            <QueryErrorState
              title="Gagal memuat matriks bulanan"
              message="Data karyawan atau catatan absensi bulanan gagal diambil dari server."
              onRetry={refetchMonthly}
            />
          ) : matrixRows.length === 0 ? (
            <div className="p-10 text-center text-outline font-body text-body-sm">
              Tidak ada karyawan aktif untuk ditampilkan pada matriks bulan ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-muted border-b border-border">
                  <tr>
                    <th className="px-3 py-2.5 font-label text-label-md text-on-surface-muted sticky left-0 bg-surface-muted z-20 min-w-[230px] max-w-[260px] border-r border-border">
                      Karyawan
                    </th>
                    <th className="px-3 py-2.5 font-label text-label-md text-on-surface-muted whitespace-nowrap">Site</th>
                    <th className="px-3 py-2.5 font-label text-label-md text-on-surface-muted text-right whitespace-nowrap">Hadir</th>
                    <th className="px-3 py-2.5 font-label text-label-md text-on-surface-muted text-right whitespace-nowrap">Telat</th>
                    <th className="px-3 py-2.5 font-label text-label-md text-on-surface-muted text-right whitespace-nowrap">Izin/Cuti</th>
                    <th className="px-3 py-2.5 font-label text-label-md text-on-surface-muted text-right whitespace-nowrap">Alpha</th>
                    <th className="px-3 py-2.5 font-label text-label-md text-on-surface-muted text-right whitespace-nowrap">Denda</th>
                    <th className="px-3 py-2.5 font-label text-label-md text-on-surface-muted text-right whitespace-nowrap">Kehadiran</th>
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

                    const posLabel = item.employee.position
                      ? formatPositionLabel(item.employee.position)
                      : '';
                    return (
                      <tr key={item.employee.id} className="group hover:bg-surface transition-colors">
                        <td className="px-3 py-2.5 sticky left-0 bg-surface-card group-hover:bg-surface z-10 border-r border-border min-w-[230px] max-w-[260px] transition-colors">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <UserAvatar
                              src={item.employee.avatar_url}
                              name={item.employee.full_name}
                              size="sm"
                              variant="muted"
                            />
                            <div className="flex flex-col min-w-0">
                              <span
                                className="font-label text-label-md text-on-surface-card truncate"
                                title={item.employee.full_name}
                              >
                                {item.employee.full_name}
                              </span>
                              <span className="font-mono text-[12px] text-outline tabular-nums truncate">
                                {formatEmployeeIdentityCode(item.employee, '-')}
                              </span>
                              {posLabel && (
                                <span
                                  className="font-body text-[12px] text-outline truncate"
                                  title={posLabel}
                                >
                                  {posLabel}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-body text-body-sm text-on-surface-muted whitespace-nowrap">
                          {item.employee.satker?.name ?? item.employee.work_location?.name ?? 'Fleksibel'}
                        </td>
                        <td className="px-3 py-2.5 font-body text-body-md text-on-success-bg text-right tabular-nums">
                          {item.present}
                        </td>
                        <td className="px-3 py-2.5 font-body text-body-md text-on-warning-bg text-right tabular-nums">
                          {item.late}
                        </td>
                        <td className="px-3 py-2.5 font-body text-body-md text-on-surface-card text-right tabular-nums">
                          {item.leaveOrPermit}
                        </td>
                        <td className="px-3 py-2.5 font-body text-body-md text-on-error-bg text-right tabular-nums">
                          {item.alpha}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-mono-sm text-on-surface-muted text-right whitespace-nowrap tabular-nums">
                          {item.totalFineIdr > 0 ? formatCurrencyIdr(item.totalFineIdr) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <Badge variant={rateVariant} size="sm">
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
                                      ? `${item.employee.full_name} (${dateStr}): ${ATTENDANCE_STATUS_LABELS[att.status]}${
                                          att.needs_review
                                            ? ` — ${formatAttendanceReviewSummary(att.needs_review, att.risk_flags)}`
                                            : ''
                                        }`
                                      : `Koreksi ${item.employee.full_name} (${dateStr})`
                                  }
                                  onClick={() => {
                                    setCorrectionTarget(att ?? null);
                                    setCorrectionPresetDate(dateStr);
                                    setCorrectionPresetEmpId(item.employee.id);
                                    setCorrectionOpen(true);
                                  }}
                                  className={`w-7 h-7 rounded-sm font-mono text-mono-sm inline-flex items-center justify-center transition-colors ${cellColor} ${
                                    att?.needs_review ? 'ring-1 ring-warning' : ''
                                  }`}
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
        </>
      )}

      {/* Selfie Photo Inspection Modal */}
      <SelfieInspectionModal
        attendance={inspectTarget}
        regionsMap={regionsMap}
        onClose={() => setInspectTarget(null)}
      />
    </div>
  );
}

export default AttendanceRecapPage;
