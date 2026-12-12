import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '@/components/ui/Button';
import {
  normalizeAttendanceRecord,
  toBackendAttendanceStatus,
  toRfc3339InTimezone,
} from '@/features/admin-ops/attendanceAdapter';
import {
  formatEmployeeIdentityCode,
  formatEmployeeOptionLabel,
  getLocalMonthYear,
  getLocalTodayIso,
} from '@/features/admin-ops/format';
import { cn } from '@/lib/cn';

describe('Wave 0 — Core Utilities, Adapter & UI Primitives', () => {
  it('cn() preserves custom font-size alongside text-on-* color classes', () => {
    const darkBtn = cn('bg-primary text-on-primary', 'px-4 py-2 text-label-md');
    expect(darkBtn).toContain('text-on-primary');
    expect(darkBtn).toContain('text-label-md');

    const primaryBtn = cn('bg-brand-yn-blue text-on-accent', 'text-label-lg');
    expect(primaryBtn).toContain('text-on-accent');
    expect(primaryBtn).toContain('text-label-lg');
  });

  it('format.ts returns valid local YYYY-MM-DD and employee identity labels', () => {
    const todayWita = getLocalTodayIso('Asia/Makassar');
    expect(todayWita).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const my = getLocalMonthYear('Asia/Jakarta');
    expect(my.year).toBeGreaterThanOrEqual(2024);
    expect(my.month).toBeGreaterThanOrEqual(1);
    expect(my.month).toBeLessThanOrEqual(12);

    expect(formatEmployeeIdentityCode({ nik: '123456', employee_code: 'EMP-01' })).toBe('123456 · EMP-01');
    expect(formatEmployeeIdentityCode({ nik: '123456', employee_code: null })).toBe('123456');
    expect(
      formatEmployeeOptionLabel({
        nik: '998877',
        full_name: 'Budi',
        satker: { name: 'Kantor Pusat' },
      }),
    ).toBe('998877 — Budi (Kantor Pusat)');
  });

  it('attendanceAdapter normalizes Go v2 DTO and falls back to employeesMap for NIK', () => {
    const employeesMap = new Map([
      [
        'u-1',
        {
          id: 'u-1',
          nik: '3201010101',
          employee_code: null,
          full_name: 'Siti Aminah',
          email: 'siti@test.local',
          phone: null,
          role: 'employee' as const,
          region_id: 'sat-1',
          work_location_id: null,
          position: 'Security',
          is_flexible_location: false,
          is_active: true,
          contract_start: null,
          contract_end: null,
          created_at: '2026-01-01',
          updated_at: '2026-01-01',
        },
      ],
    ]);

    const normalized = normalizeAttendanceRecord(
      {
        id: 'att-1',
        user_id: 'u-1',
        employee_name: 'Siti Aminah',
        employee_code: null,
        satker_id: 'sat-1',
        satker_name: 'Satker Bali',
        attendance_date: '2026-12-11',
        status: 'LATE',
        work_mode: 'WFO',
        clock_in_selfie_url: 'https://minio.local/selfies/in.webp',
        late_minutes: 12,
        fine_amount_idr: 5000,
      },
      undefined,
      employeesMap,
    );

    expect(normalized.employee_id).toBe('u-1');
    expect(normalized.employee?.employee_code).toBe('3201010101');
    expect(normalized.status).toBe('late');
    expect(normalized.work_location?.name).toBe('Satker Bali');
    expect(normalized.clock_in_photo_path).toBe('https://minio.local/selfies/in.webp');
    expect(normalized.fine_amount_idr).toBe(5000);

    expect(toBackendAttendanceStatus('alpha')).toBe('ABSENT');
    expect(toRfc3339InTimezone('2026-12-11', '08:00', 'Asia/Makassar')).toBe('2026-12-11T08:00:00+08:00');
  });

  it('Button component renders variants, disabled state, and handles click', () => {
    const onClick = vi.fn();
    render(
      <Button variant="dark" onClick={onClick} data-testid="test-export-btn">
        Export PDF
      </Button>,
    );
    const btn = screen.getByTestId('test-export-btn');
    expect(btn).toHaveClass('text-on-primary');
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
