import type { AttendanceStatus } from '@hris/shared';
import type { NormalizedAttendance } from '@/features/admin-ops/attendanceAdapter';

export interface MonthlyEmployeeInsights {
  presentCount: number;
  onTimeCount: number;
  lateCount: number;
  lateMinutesTotal: number;
  leaveOrPermitCount: number;
  alphaCount: number;
  fineTotalIdr: number;
  totalWorkMinutes: number;
  /** Percentage of present days that were on-time (0..100), null if no attendance yet. */
  onTimeRatePct: number | null;
  /** Consecutive on-time present days ending at the most recent workday record in this month. */
  currentOnTimeStreak: number;
  /** Lookup map keyed by day of month (1..31). */
  byDay: Record<number, NormalizedAttendance>;
}

export interface CalendarCell {
  /** Day of month (1..31), or null for leading/trailing padding cells. */
  day: number | null;
  /** ISO date YYYY-MM-DD when day is non-null. */
  isoDate: string | null;
}

const PRESENT_STATUSES: ReadonlySet<AttendanceStatus> = new Set([
  'present',
  'late',
  'early_leave',
  'late_early_leave',
]);

const LEAVE_STATUSES: ReadonlySet<AttendanceStatus> = new Set([
  'leave',
  'sick',
  'permit',
  'unpaid_leave',
]);

/**
 * Returns a warm Indonesian time-of-day greeting based on the Satker's local timezone.
 */
export function getTimeOfDayGreeting(date: Date, timeZone: string): string {
  let hour = date.getHours();
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const parsed = Number(parts.find((p) => p.type === 'hour')?.value);
    if (Number.isFinite(parsed)) {
      hour = parsed === 24 ? 0 : parsed;
    }
  } catch {
    // Keep device local hour if timezone is invalid.
  }

  if (hour >= 4 && hour < 11) return 'Selamat Pagi';
  if (hour >= 11 && hour < 15) return 'Selamat Siang';
  if (hour >= 15 && hour < 18) return 'Selamat Sore';
  return 'Selamat Malam';
}

/**
 * Formats total work minutes as a compact Indonesian duration string (e.g. "152j 30m").
 */
export function formatWorkDurationCompact(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}j`;
  return `${hours}j ${mins}m`;
}

/**
 * Derives monthly employee performance & attendance insights from normalized records.
 * Pure function so it can be unit-tested deterministically.
 */
export function computeMonthlyInsights(
  attendances: readonly NormalizedAttendance[],
): MonthlyEmployeeInsights {
  let presentCount = 0;
  let onTimeCount = 0;
  let lateCount = 0;
  let lateMinutesTotal = 0;
  let leaveOrPermitCount = 0;
  let alphaCount = 0;
  let fineTotalIdr = 0;
  let totalWorkMinutes = 0;
  const byDay: Record<number, NormalizedAttendance> = {};

  for (const item of attendances) {
    const dayNum = Number(item.attendance_date.slice(8, 10));
    if (dayNum >= 1 && dayNum <= 31) {
      byDay[dayNum] = item;
    }

    const isPresent = PRESENT_STATUSES.has(item.status);
    const isLate =
      item.status === 'late' ||
      item.status === 'late_early_leave' ||
      item.late_minutes > 0;

    if (isPresent) {
      presentCount += 1;
      if (!isLate) {
        onTimeCount += 1;
      }
    }
    if (isLate) {
      lateCount += 1;
      lateMinutesTotal += Math.max(0, item.late_minutes ?? 0);
    }
    if (LEAVE_STATUSES.has(item.status)) {
      leaveOrPermitCount += 1;
    }
    if (item.status === 'alpha' || item.status === 'no_clock_out') {
      alphaCount += 1;
    }
    fineTotalIdr += Math.max(0, item.fine_amount_idr ?? 0);

    if (typeof item.work_duration_minutes === 'number' && item.work_duration_minutes > 0) {
      totalWorkMinutes += item.work_duration_minutes;
    } else if (item.clock_in_at && item.clock_out_at) {
      const diffMin = Math.round(
        (Date.parse(item.clock_out_at) - Date.parse(item.clock_in_at)) / 60_000,
      );
      if (Number.isFinite(diffMin) && diffMin > 0) {
        totalWorkMinutes += diffMin;
      }
    }
  }

  // Compute current on-time streak from latest recorded workday backwards.
  const sortedDesc = [...attendances].sort((a, b) =>
    b.attendance_date.localeCompare(a.attendance_date),
  );
  let currentOnTimeStreak = 0;
  for (const item of sortedDesc) {
    // Non-working days (holiday/off/approved leave) do not break an active streak.
    if (
      item.status === 'holiday' ||
      item.status === 'off' ||
      LEAVE_STATUSES.has(item.status)
    ) {
      continue;
    }
    const isPresent = PRESENT_STATUSES.has(item.status);
    const isLate =
      item.status === 'late' ||
      item.status === 'late_early_leave' ||
      item.late_minutes > 0;
    if (isPresent && !isLate) {
      currentOnTimeStreak += 1;
    } else {
      break;
    }
  }

  const onTimeRatePct =
    presentCount > 0 ? Math.round((onTimeCount / presentCount) * 100) : null;

  return {
    presentCount,
    onTimeCount,
    lateCount,
    lateMinutesTotal,
    leaveOrPermitCount,
    alphaCount,
    fineTotalIdr,
    totalWorkMinutes,
    onTimeRatePct,
    currentOnTimeStreak,
    byDay,
  };
}

/**
 * Generates a Monday-first calendar grid (weeks of 7 cells) for the given year & 1-indexed month.
 */
export function buildCalendarWeeks(year: number, month: number): CalendarCell[][] {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  // Convert JS Sunday=0..Saturday=6 to Monday=0..Sunday=6
  const firstJsDay = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const leadingEmpty = (firstJsDay + 6) % 7;

  const cells: CalendarCell[] = [];
  for (let i = 0; i < leadingEmpty; i += 1) {
    cells.push({ day: null, isoDate: null });
  }
  const mm = String(month).padStart(2, '0');
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push({
      day: d,
      isoDate: `${year}-${mm}-${String(d).padStart(2, '0')}`,
    });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ day: null, isoDate: null });
  }

  const weeks: CalendarCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }
  return weeks;
}
