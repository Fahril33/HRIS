import { describe, expect, it } from 'vitest';
import type { NormalizedAttendance } from '@/features/admin-ops/attendanceAdapter';
import {
  buildCalendarWeeks,
  computeMonthlyInsights,
  formatWorkDurationCompact,
  getTimeOfDayGreeting,
} from '@/features/mobile/employeeDashboardMetrics';

function makeRecord(overrides: Partial<NormalizedAttendance>): NormalizedAttendance {
  return {
    id: 'att-1',
    employee_id: 'emp-1',
    region_id: 'sat-1',
    work_location_id: 'sat-1',
    shift_id: 'sh-1',
    attendance_date: '2026-12-10',
    status: 'present',
    clock_in_at: '2026-12-10T00:00:00Z',
    clock_in_lat: -0.89,
    clock_in_lng: 119.87,
    clock_in_accuracy_m: 12,
    clock_in_distance_m: 10,
    clock_in_photo_path: null,
    clock_out_at: '2026-12-10T09:00:00Z',
    clock_out_lat: -0.89,
    clock_out_lng: 119.87,
    clock_out_accuracy_m: 12,
    clock_out_distance_m: 10,
    clock_out_photo_path: null,
    late_minutes: 0,
    early_leave_minutes: 0,
    work_duration_minutes: 480,
    fine_amount_idr: 0,
    is_outside_radius: false,
    needs_review: false,
    risk_flags: [],
    ess_request_id: null,
    notes: null,
    corrected_by: null,
    corrected_at: null,
    created_at: '2026-12-10T00:00:00Z',
    updated_at: '2026-12-10T09:00:00Z',
    ...overrides,
  };
}

describe('employeeDashboardMetrics', () => {
  it('computes Indonesian greeting accurately for Satker timezone', () => {
    // 01:00 UTC = 09:00 WITA (Pagi), 05:00 UTC = 13:00 WITA (Siang), 08:30 UTC = 16:30 WITA (Sore), 12:00 UTC = 20:00 WITA (Malam)
    expect(getTimeOfDayGreeting(new Date('2026-12-27T01:00:00Z'), 'Asia/Makassar')).toBe('Selamat Pagi');
    expect(getTimeOfDayGreeting(new Date('2026-12-27T05:00:00Z'), 'Asia/Makassar')).toBe('Selamat Siang');
    expect(getTimeOfDayGreeting(new Date('2026-12-27T08:30:00Z'), 'Asia/Makassar')).toBe('Selamat Sore');
    expect(getTimeOfDayGreeting(new Date('2026-12-27T12:00:00Z'), 'Asia/Makassar')).toBe('Selamat Malam');
  });

  it('formats work duration compactly', () => {
    expect(formatWorkDurationCompact(0)).toBe('0m');
    expect(formatWorkDurationCompact(45)).toBe('45m');
    expect(formatWorkDurationCompact(480)).toBe('8j');
    expect(formatWorkDurationCompact(515)).toBe('8j 35m');
  });

  it('computes monthly insights, on-time rate, and active on-time streak across holidays', () => {
    const records: NormalizedAttendance[] = [
      makeRecord({ id: '1', attendance_date: '2026-12-01', status: 'late', late_minutes: 15, fine_amount_idr: 25000, work_duration_minutes: 465 }),
      makeRecord({ id: '2', attendance_date: '2026-12-02', status: 'present', work_duration_minutes: 480 }),
      makeRecord({ id: '3', attendance_date: '2026-12-03', status: 'leave', work_duration_minutes: 0, clock_in_at: null, clock_out_at: null }),
      makeRecord({ id: '4', attendance_date: '2026-12-04', status: 'present', work_duration_minutes: 490 }),
      makeRecord({ id: '5', attendance_date: '2026-12-05', status: 'present', work_duration_minutes: 480 }),
    ];

    const insights = computeMonthlyInsights(records);
    expect(insights.presentCount).toBe(4);
    expect(insights.onTimeCount).toBe(3);
    expect(insights.lateCount).toBe(1);
    expect(insights.lateMinutesTotal).toBe(15);
    expect(insights.leaveOrPermitCount).toBe(1);
    expect(insights.fineTotalIdr).toBe(25000);
    expect(insights.totalWorkMinutes).toBe(1915);
    expect(insights.onTimeRatePct).toBe(75);
    // Days 5, 4, (leave on 3 skipped), 2 -> 3 consecutive on-time days before late on day 1
    expect(insights.currentOnTimeStreak).toBe(3);
    expect(insights.byDay[5]?.id).toBe('5');
  });

  it('builds a Monday-first calendar matrix with exact day alignment', () => {
    // December 2026 starts on Tuesday (index 1 in Monday-first week) and has 31 days
    const weeks = buildCalendarWeeks(2026, 12);
    expect(weeks.length).toBe(5);
    expect(weeks[0]![0]).toEqual({ day: null, isoDate: null });
    expect(weeks[0]![1]).toEqual({ day: 1, isoDate: '2026-12-01' });
    const allDays = weeks.flat().filter((c) => c.day !== null);
    expect(allDays).toHaveLength(31);
    expect(allDays[30]).toEqual({ day: 31, isoDate: '2026-12-31' });
  });
});
