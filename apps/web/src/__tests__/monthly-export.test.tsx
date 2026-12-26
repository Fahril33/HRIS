import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useQuery } from '@tanstack/react-query';
import { useAttendanceRecapData } from '@/features/admin-ops/useAttendanceRecapData';

vi.mock('@tanstack/react-query', () => ({ useQuery: vi.fn() }));

describe('Monthly export totals', () => {
  it('retains inactive employees and computes the full month when filtering present status', () => {
    const employee = { id: 'emp', role: 'EMPLOYEE', account_status: 'INACTIVE', full_name: 'Pegawai', employee_code: 'EMP' };
    const attendance = (status: string, day: string) => ({
      id: day, employee_id: 'emp', attendance_date: '2026-12-' + day,
      employee, status, fine_amount_idr: 0, is_outside_radius: false,
    });
    vi.mocked(useQuery).mockImplementation((options: unknown) => {
      const { queryKey } = options as { queryKey: string[] };
      const data = queryKey[0] === 'employees' ? [employee]
        : queryKey[1] === 'monthly-matrix' ? [attendance('present', '01'), attendance('alpha', '02')]
        : { data: [] };
      return { data, isLoading: false, isFetching: false, isError: false } as never;
    });
    const { result } = renderHook(() => useAttendanceRecapData({
      viewMode: 'monthly', regionId: null, regionsMap: new Map(), siteFilter: '', statusFilter: 'present',
      dateFrom: '2026-12-01', dateTo: '2026-12-31', page: 1,
      monthRange: { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
    }));
    expect(result.current.monthlyExportReady).toBe(true);
    expect(result.current.matrixRows).toHaveLength(1);
    expect(result.current.matrixRows[0]?.attendanceRatePct).toBe(50);
    expect(result.current.matrixRows[0]?.byDay[2]?.status).toBe('alpha');
  });
});
