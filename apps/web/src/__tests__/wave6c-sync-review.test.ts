import { describe, expect, it } from 'vitest';
import type { Region } from '@hris/shared';
import {
  diffSyncVersionDomains,
  type SyncVersionDomains,
} from '@/core/query/useSyncVersionsPolling';
import {
  formatAttendanceRadiusStatus,
  normalizeAttendanceRecord,
} from '@/features/admin-ops/attendanceAdapter';

const BASE_DOMAINS: SyncVersionDomains = {
  attendance: 10,
  daily_reports: 5,
  leave_requests: 3,
  employees: 2,
  satkers: 1,
  leaderboard: 4,
  dashboard: 10,
};

describe('Wave 6C — Sync Versions & Attendance Review', () => {
  it('returns empty list on initial baseline (previous is null)', () => {
    expect(diffSyncVersionDomains(null, BASE_DOMAINS)).toEqual([]);
  });

  it('ignores fail-open zeros and unchanged counters', () => {
    const zeros: SyncVersionDomains = {
      attendance: 0,
      daily_reports: 0,
      leave_requests: 0,
      employees: 0,
      satkers: 0,
      leaderboard: 0,
      dashboard: 0,
    };
    expect(diffSyncVersionDomains(zeros, zeros)).toEqual([]);
    expect(diffSyncVersionDomains(BASE_DOMAINS, { ...BASE_DOMAINS })).toEqual([]);
  });

  it('detects only domains whose monotonic counter strictly increased', () => {
    const next: SyncVersionDomains = {
      ...BASE_DOMAINS,
      attendance: 11,
      leaderboard: 6,
    };
    expect(diffSyncVersionDomains(BASE_DOMAINS, next)).toEqual(['attendance', 'leaderboard']);
  });

  it('maps reviewed_at, reviewed_by, and review_note in normalizeAttendanceRecord', () => {
    const normalized = normalizeAttendanceRecord({
      id: 'att-1',
      attendance_date: '2026-12-27',
      status: 'PRESENT',
      needs_review: false,
      risk_flags: ['BUSINESS_TRIP'],
      reviewed_at: '2026-12-27T08:30:00Z',
      reviewed_by: 'hrd-uuid-1',
      review_note: 'Sesuai surat tugas lapangan.',
    });
    expect(normalized.needs_review).toBe(false);
    expect(normalized.risk_flags).toEqual(['BUSINESS_TRIP']);
    expect(normalized.reviewed_at).toBe('2026-12-27T08:30:00Z');
    expect(normalized.reviewed_by).toBe('hrd-uuid-1');
    expect(normalized.review_note).toBe('Sesuai surat tugas lapangan.');
  });

  it('never flags WFH, BUSINESS_TRIP, or non-clock LEAVE as is_outside_radius, while flagging WFO beyond radius', () => {
    const satker = {
      id: 'satker-1',
      code: 'PLU',
      name: 'Kantor Palu',
      timezone: 'Asia/Makassar',
      is_active: true,
      radius_meters: 150,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    } as Region & { radius_meters: number };
    const regionsMap = new Map<string, Region>([[satker.id, satker]]);

    const wfh = normalizeAttendanceRecord(
      {
        id: 'att-wfh',
        satker_id: satker.id,
        attendance_date: '2026-12-27',
        status: 'PRESENT',
        work_mode: 'WFH',
        clock_in_at: '2026-12-27T00:05:00Z',
        clock_in_distance_meters: 5200,
      },
      regionsMap,
    );
    expect(wfh.is_outside_radius).toBe(false);
    expect(formatAttendanceRadiusStatus(wfh, false)).toBe('WFH (Bebas Radius)');
    expect(formatAttendanceRadiusStatus(wfh, true)).toBe('WFH');

    const businessTrip = normalizeAttendanceRecord(
      {
        id: 'att-bt',
        satker_id: satker.id,
        attendance_date: '2026-12-27',
        status: 'PRESENT',
        work_mode: 'BUSINESS_TRIP',
        clock_in_at: '2026-12-27T00:05:00Z',
        clock_in_distance_meters: 12000,
        needs_review: true,
        risk_flags: ['BUSINESS_TRIP'],
      },
      regionsMap,
    );
    expect(businessTrip.is_outside_radius).toBe(false);
    expect(formatAttendanceRadiusStatus(businessTrip, false)).toBe('Dinas Luar (Bebas Radius)');
    expect(formatAttendanceRadiusStatus(businessTrip, true)).toBe('Dinas Luar');

    const wfoOutside = normalizeAttendanceRecord(
      {
        id: 'att-wfo-out',
        satker_id: satker.id,
        attendance_date: '2026-12-27',
        status: 'PRESENT',
        work_mode: 'WFO',
        clock_in_at: '2026-12-27T00:05:00Z',
        clock_in_distance_meters: 320,
      },
      regionsMap,
    );
    expect(wfoOutside.is_outside_radius).toBe(true);
    expect(formatAttendanceRadiusStatus(wfoOutside, false)).toBe('Luar Radius');
    expect(formatAttendanceRadiusStatus(wfoOutside, true)).toBe('Luar');

    const leave = normalizeAttendanceRecord(
      {
        id: 'att-leave',
        satker_id: satker.id,
        attendance_date: '2026-12-27',
        status: 'LEAVE',
      },
      regionsMap,
    );
    expect(leave.is_outside_radius).toBe(false);
    expect(formatAttendanceRadiusStatus(leave, false)).toBe('—');
    expect(formatAttendanceRadiusStatus(leave, true)).toBe('—');
  });
});
