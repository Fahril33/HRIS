import { fetchAllPages } from './pagination';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { daysUntil, type Region } from '@hris/shared';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useToast } from '@/components/ui';
import {
  normalizeAttendanceRecord,
  type BackendAttendanceDTO,
} from '@/features/admin-ops/attendanceAdapter';
import { formatDateShort } from '@/features/admin-ops/format';
import type { EmployeeWithRelations } from '@/features/admin-ops/types';

export interface DashboardSummaryDTO {
  date: string;
  satker_id: string | null;
  active_employees: number;
  pending_approvals: number;
  total_attendance_records: number;
  present_count: number;
  late_count: number;
  leave_or_sick_count: number;
  absent_count: number;
  not_yet_clocked_in: number;
  outside_radius_count: number;
  attendance_rate_pct: number;
}

interface UseDashboardDataParams {
  regionId: string | null;
  regionsMap: Map<string, Region>;
  activeRegion: Region | null;
  selectedDate: string;
  todayDefault: string;
}

export function useDashboardData({
  regionId,
  regionsMap,
  activeRegion,
  selectedDate,
  todayDefault,
}: UseDashboardDataParams) {
  const toast = useToast();
  const [exportingType, setExportingType] = useState<'excel' | 'pdf' | null>(null);

  // Opt-in server-side KPI aggregation (backend currently does not expose /dashboard/summary).
  const dashboardSummaryEnabled = process.env.NEXT_PUBLIC_ENABLE_DASHBOARD_SUMMARY === 'true';
  const {
    data: summaryData,
    isLoading: isLoadingSummary,
    isFetching: isFetchingSummary,
    isError: isErrorSummary,
    refetch: refetchSummary,
  } = useQuery({
    queryKey: ['dashboard', 'summary', regionId, selectedDate],
    enabled: dashboardSummaryEnabled,
    queryFn: async () => {
      try {
        return await apiClient.get<DashboardSummaryDTO>('/dashboard/summary', {
          query: {
            satker_id: regionId ?? undefined,
            date: selectedDate,
          },
        });
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 404) {
          return null;
        }
        throw err;
      }
    },
    refetchInterval: dashboardSummaryEnabled ? 30_000 : false,
    retry: false,
  });

  // Active employees sample for identity lookup & expiring contracts widget.
  const {
    data: activeEmployeesRes,
    isLoading: isLoadingActiveEmployeesRaw,
    isFetching: isFetchingActiveEmployees,
    isError: isErrorActiveEmployees,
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

  // Pending employee registrations (top 5 preview).
  const {
    data: pendingRegistrationsRes,
    isLoading: isLoadingPendingRaw,
    isFetching: isFetchingPending,
    isError: isErrorPending,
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

  // Server-side expiring contracts query (never truncated by limit=100).
  const {
    data: expiringRes,
    isLoading: isLoadingExpiringRaw,
    isFetching: isFetchingExpiring,
    refetch: refetchExpiring,
  } = useQuery({
    queryKey: ['employees', 'expiring-contracts', regionId],
    queryFn: () =>
      apiClient.getPaginated<EmployeeWithRelations[]>('/employees', {
        query: {
          satker_id: regionId ?? undefined,
          account_status: 'ACTIVE',
          role: 'EMPLOYEE',
          contract_expiring_days: 30,
          limit: 6,
        },
      }),
    staleTime: 60_000,
    retry: false,
  });

  // Live attendance feed (latest 20 rows for the table preview).
  const {
    data: attendanceRes,
    isLoading: isLoadingAttendance,
    isFetching: isFetchingAttendance,
    isError: isErrorAttendance,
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

  // Prefer server-aggregated KPIs when available; fall back to client computation otherwise.
  const totalActiveEmployees =
    summaryData?.active_employees ?? activeEmployeesRes?.meta?.total ?? activeEmployeesList.length;

  const pendingRegistrationsCount =
    summaryData?.pending_approvals ??
    pendingRegistrationsRes?.meta?.total ??
    pendingRegistrationsList.length;

  const totalAttendanceToday =
    summaryData?.total_attendance_records ??
    attendanceRes?.meta?.total ??
    allTodayAttendances.length;

  const fallbackPresentCount = useMemo(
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
  const presentCount = summaryData?.present_count ?? fallbackPresentCount;

  const fallbackLateCount = useMemo(
    () =>
      allTodayAttendances.filter(
        (row) => row.status === 'late' || row.status === 'late_early_leave',
      ).length,
    [allTodayAttendances],
  );
  const lateCount = summaryData?.late_count ?? fallbackLateCount;

  const notYetCount =
    summaryData?.not_yet_clocked_in ?? Math.max(0, totalActiveEmployees - totalAttendanceToday);

  const livePresentPct =
    summaryData !== undefined && summaryData !== null
      ? totalActiveEmployees > 0
        ? `${summaryData.attendance_rate_pct.toFixed(1).replace('.', ',')}%`
        : undefined
      : totalActiveEmployees > 0
        ? `${((presentCount / totalActiveEmployees) * 100).toFixed(1).replace('.', ',')}%`
        : undefined;

  const outsideRadiusRows = useMemo(
    () => allTodayAttendances.filter((row) => row.is_outside_radius),
    [allTodayAttendances],
  );
  const outsideRadiusCount = summaryData?.outside_radius_count ?? outsideRadiusRows.length;

  const fallbackExpiringEmployees = useMemo(() => {
    return activeEmployeesList
      .filter((emp) => {
        if (!emp.contract_end) return false;
        const remaining = daysUntil(emp.contract_end, todayDefault);
        return remaining >= 0 && remaining <= 30;
      })
      .sort((a, b) => (a.contract_end ?? '').localeCompare(b.contract_end ?? ''))
      .slice(0, 6);
  }, [activeEmployeesList, todayDefault]);

  const expiringEmployees = expiringRes?.data ?? fallbackExpiringEmployees;
  const expiringTotal = expiringRes?.meta?.total ?? expiringEmployees.length;

  const hasSummary = summaryData !== undefined && summaryData !== null;
  const isLoadingActiveEmployees = !hasSummary && (isLoadingSummary || isLoadingActiveEmployeesRaw);
  const isLoadingAttendanceKpi = !hasSummary && (isLoadingSummary || isLoadingAttendance);
  const isLoadingPendingKpi = !hasSummary && (isLoadingSummary || isLoadingPendingRaw);
  const isLoadingPendingList = isLoadingPendingRaw;
  const isLoadingContracts = isLoadingExpiringRaw && isLoadingActiveEmployeesRaw;

  const isAnyLoading =
    isLoadingActiveEmployees ||
    isLoadingAttendance ||
    isLoadingPendingList ||
    isLoadingContracts;

  const isAnyFetching =
    isFetchingSummary ||
    isFetchingActiveEmployees ||
    isFetchingPending ||
    isFetchingExpiring ||
    isFetchingAttendance;

  const isActiveEmployeesError = !hasSummary && isErrorActiveEmployees;
  const isAttendanceKpiError = !hasSummary && isErrorAttendance;
  const isPendingKpiError = !hasSummary && isErrorPending;
  const hasError =
    isErrorSummary || isErrorActiveEmployees || isErrorAttendance || isErrorPending;

  const [isSlowLoading, setIsSlowLoading] = useState(false);
  useEffect(() => {
    if (!isAnyLoading) {
      setIsSlowLoading(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setIsSlowLoading(true);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [isAnyLoading]);

  const handleRefreshAll = () => {
    void Promise.all([
      ...(dashboardSummaryEnabled ? [refetchSummary()] : []),
      refetchActiveEmployees(),
      refetchPendingRegistrations(),
      refetchExpiring(),
      refetchAttendance(),
    ]);
    toast.info('Memuat ulang data dashboard...');
  };

  const handleExport = async (kind: 'excel' | 'pdf') => {
    if (exportingType) return;
    setExportingType(kind);
    try {
      const records = await fetchAllPages<BackendAttendanceDTO>('/attendances', {
        satker_id: regionId ?? undefined, start_date: selectedDate, end_date: selectedDate,
      });
      const rows = records.map(row => normalizeAttendanceRecord(row, regionsMap, employeesMap));
      const meta = {
        title: 'Ringkasan Kehadiran Harian — Yudha Nusantara HRIS',
        regionLabel: activeRegion ? `${activeRegion.name} (${activeRegion.code})` : 'Semua Wilayah',
        periodLabel: formatDateShort(selectedDate),
        regionsMap,
      };

      const exporters = await import('@/features/admin-ops/exporters');
      if (kind === 'excel') {
        await exporters.exportDailyAttendanceToExcel(rows, meta, `kehadiran-${selectedDate}.xlsx`);
      } else {
        exporters.exportDailyAttendanceToPdf(rows, meta, `kehadiran-${selectedDate}.pdf`);
      }
      toast.success(`Export ${kind.toUpperCase()} berhasil diunduh`);
    } catch (err) {
      toast.error(
        'Export gagal',
        err instanceof Error ? err.message : 'Gagal mengekspor data',
      );
    } finally {
      setExportingType(null);
    }
  };

  return {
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
    isAttendanceError: isErrorAttendance,
    isContractsError: isErrorActiveEmployees,
    isPendingKpiError,
    isPendingError: isErrorPending,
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
    outsideRadiusCount,
    expiringEmployees,
    expiringTotal,
    handleRefreshAll,
    handleExport,
  };
}
