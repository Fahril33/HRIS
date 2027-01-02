import { fetchAllPages } from './pagination';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { APP_CONSTANTS, type AttendanceStatus, type Region } from '@hris/shared';
import { apiClient } from '@/core/connection/apiClient';
import {
  normalizeAttendanceRecord,
  toBackendAttendanceStatus,
  type BackendAttendanceDTO,
  type NormalizedAttendance,
} from '@/features/admin-ops/attendanceAdapter';
import type { MonthlyMatrixRow } from '@/features/admin-ops/exporters';
import type {
  AttendanceWithRelations,
  EmployeeWithRelations,
  WorkLocationWithRegion,
} from '@/features/admin-ops/types';

export interface ExtendedMatrixRow extends MonthlyMatrixRow {
  totalFineIdr: number;
}

export async function fetchAllAttendances(
  query: Record<string, string | undefined>,
  regionsMap?: Map<string, Region>,
  employeesMap?: Map<string, EmployeeWithRelations>,
  signal?: AbortSignal,
): Promise<NormalizedAttendance[]> {
  const rows = await fetchAllPages<BackendAttendanceDTO>('/attendances', query, { signal });
  return rows.map(row => normalizeAttendanceRecord(row, regionsMap, employeesMap));
}

export async function fetchAllEmployees(
  query: Record<string, string | undefined>,
  signal?: AbortSignal,
): Promise<EmployeeWithRelations[]> {
  return fetchAllPages<EmployeeWithRelations>('/employees', query, { signal });
}

interface UseAttendanceRecapParams {
  viewMode: 'daily' | 'monthly';
  regionId: string | null;
  regionsMap: Map<string, Region>;
  siteFilter: string;
  statusFilter: AttendanceStatus | '';
  needsReviewOnly?: boolean;
  search?: string;
  dateFrom: string;
  dateTo: string;
  page: number;
  monthRange: { dateFrom: string; dateTo: string };
}

export function useAttendanceRecapData({
  viewMode,
  regionId,
  regionsMap,
  siteFilter,
  statusFilter,
  needsReviewOnly = false,
  search = '',
  dateFrom,
  dateTo,
  page,
  monthRange,
}: UseAttendanceRecapParams) {
  const { data: sitesRes } = useQuery({
    queryKey: ['satkers', 'recap-filter', regionId],
    queryFn: () =>
      apiClient.getPaginated<WorkLocationWithRegion[]>('/satkers', {
        query: { limit: APP_CONSTANTS.MAX_PAGE_SIZE },
      }),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });

  const sites = useMemo(() => {
    const allSites = sitesRes?.data ?? [];
    if (!regionId) return allSites;
    return allSites.filter((s) => s.id === regionId);
  }, [sitesRes?.data, regionId]);

  const {
    data: rawEmployees = [],
    isLoading: isLoadingEmployees,
    isFetching: fetchingEmployees,
    isError: employeesError,
    refetch: refetchEmployees,
  } = useQuery({
    queryKey: ['employees', 'recap-all', regionId, siteFilter],
    queryFn: ({ signal }) =>
      fetchAllEmployees(
        {
          satker_id: regionId || siteFilter || undefined,
          role: 'EMPLOYEE',
        },
        signal,
      ),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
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

  const {
    data: dailyRes,
    isLoading: isLoadingDaily,
    isError: isErrorDaily,
    error: dailyError,
    refetch: refetchDaily,
  } = useQuery({
    queryKey: [
      'attendances',
      'daily-recap',
      regionId,
      siteFilter,
      statusFilter,
      needsReviewOnly,
      search,
      dateFrom,
      dateTo,
      page,
    ],
    queryFn: () =>
      apiClient.getPaginated<BackendAttendanceDTO[]>('/attendances', {
        query: {
          satker_id: regionId || siteFilter || undefined,
          status: toBackendAttendanceStatus(statusFilter),
          needs_review: needsReviewOnly ? 'true' : undefined,
          search: search || undefined,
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

  const {
    data: rawMonthlyAttendances = [],
    isLoading: isLoadingMonthly,
    isFetching: fetchingMonthly,
    isError: monthlyError,
    refetch: refetchMonthlyAttendances,
  } = useQuery({
    queryKey: [
      'attendances',
      'monthly-matrix',
      regionId,
      siteFilter,
      monthRange.dateFrom,
      monthRange.dateTo,
    ],
    queryFn: ({ signal }) =>
      fetchAllAttendances(
        {
          satker_id: regionId || siteFilter || undefined,
          start_date: monthRange.dateFrom,
          end_date: monthRange.dateTo,
        },
        regionsMap,
        employeesMap,
        signal,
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

  const matrixRows = useMemo<ExtendedMatrixRow[]>(() => {
    const attByEmp = new Map<string, NormalizedAttendance[]>();
    for (const row of monthlyAttendances) {
      const list = attByEmp.get(row.employee_id) ?? [];
      list.push(row);
      attByEmp.set(row.employee_id, list);
    }

    return employees
      .filter((emp) => {
        const empRows = attByEmp.get(emp.id) ?? [];
        if (statusFilter && !empRows.some((row) => row.status === statusFilter)) return false;
        if (needsReviewOnly && !empRows.some((row) => Boolean(row.needs_review))) return false;
        return true;
      })
      .map((emp) => {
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

        if (att.is_paid_off) {
          present += 1;
          continue;
        }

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
  }, [employees, monthlyAttendances, statusFilter, needsReviewOnly]);

  return {
    monthlyExportError: employeesError || monthlyError,
    monthlyExportReady: !isLoadingEmployees && !isLoadingMonthly && !fetchingEmployees && !fetchingMonthly && !employeesError && !monthlyError,
    sites,
    employees,
    employeesMap,
    isLoadingEmployees,
    dailyRows,
    dailyMeta: dailyRes?.meta,
    isLoadingDaily,
    isErrorDaily,
    dailyError,
    refetchDaily,
    isLoadingMonthly,
    refetchMonthly: () => {
      void refetchEmployees();
      void refetchMonthlyAttendances();
    },
    matrixRows,
  };
}
