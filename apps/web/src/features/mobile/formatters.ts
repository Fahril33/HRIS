import {
  DEFAULT_LOCALE,
  DEFAULT_TIMEZONE,
  type AttendanceStatus,
  type DeductionBreakdown,
  type EssStatus,
  type EssType,
} from '@hris/shared';
import type { BadgeVariant } from '@/components/ui';
import type { EmployeeShiftRecord } from './types';

const MONTH_NAMES_ID = [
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

export function formatMonthYear(month: number, year: number): string {
  const name = MONTH_NAMES_ID[month - 1] ?? `Bulan ${month}`;
  return `${name} ${year}`;
}

export function getMonthDateRange(month: number, year: number): { dateFrom: string; dateTo: string } {
  const mm = String(month).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const dd = String(lastDay).padStart(2, '0');
  return {
    dateFrom: `${year}-${mm}-01`,
    dateTo: `${year}-${mm}-${dd}`,
  };
}

export function shiftMonthYear(
  month: number,
  year: number,
  delta: -1 | 1,
): { month: number; year: number } {
  const totalMonths = year * 12 + (month - 1) + delta;
  return {
    year: Math.floor(totalMonths / 12),
    month: (totalMonths % 12) + 1,
  };
}

export function formatRupiah(value: number): string {
  const abs = Math.abs(Math.round(value));
  const formatted = new Intl.NumberFormat(DEFAULT_LOCALE).format(abs);
  return value < 0 ? `- Rp ${formatted}` : `Rp ${formatted}`;
}

export function formatTimeShort(isoString: string | null | undefined, timeZone: string = DEFAULT_TIMEZONE): string {
  if (!isoString) return '--:--';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '--:--';
  return new Intl.DateTimeFormat(DEFAULT_LOCALE, {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(date)
    .replace('.', ':');
}

export function formatClockFull(date: Date, timeZone: string = DEFAULT_TIMEZONE): string {
  return new Intl.DateTimeFormat(DEFAULT_LOCALE, {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
    .format(date)
    .replaceAll('.', ':');
}

export function formatFullDateId(date: Date, timeZone: string = DEFAULT_TIMEZONE): string {
  return new Intl.DateTimeFormat(DEFAULT_LOCALE, {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatShortDateId(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat(DEFAULT_LOCALE, {
    timeZone: 'UTC',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  }).format(parsed);
}

export function formatMediumDateId(isoDate: string | null | undefined): string {
  if (!isoDate) return '-';
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat(DEFAULT_LOCALE, {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export function formatDateRangeId(startDate: string, endDate: string): string {
  if (startDate === endDate) return formatMediumDateId(startDate);
  const s = new Date(`${startDate}T00:00:00Z`);
  const e = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return `${startDate} - ${endDate}`;
  }
  if (s.getUTCFullYear() === e.getUTCFullYear() && s.getUTCMonth() === e.getUTCMonth()) {
    const dayStart = String(s.getUTCDate()).padStart(2, '0');
    const endFormatted = formatMediumDateId(endDate);
    return `${dayStart}–${endFormatted}`;
  }
  return `${formatMediumDateId(startDate)} – ${formatMediumDateId(endDate)}`;
}

export function getAttendanceBadgeVariant(status: AttendanceStatus): BadgeVariant {
  switch (status) {
    case 'present':
      return 'success';
    case 'late':
    case 'early_leave':
    case 'late_early_leave':
      return 'warning';
    case 'alpha':
    case 'no_clock_out':
      return 'error';
    case 'leave':
    case 'sick':
    case 'permit':
    case 'unpaid_leave':
      return 'accent';
    case 'holiday':
    case 'off':
    default:
      return 'muted';
  }
}

export function getEssStatusBadgeVariant(status: EssStatus): BadgeVariant {
  switch (status) {
    case 'approved':
      return 'success';
    case 'pending':
      return 'warning';
    case 'rejected':
      return 'error';
    case 'cancelled':
    default:
      return 'muted';
  }
}

export function getEssTypeBadgeVariant(type: EssType): BadgeVariant {
  switch (type) {
    case 'sick':
      return 'error';
    case 'annual_leave':
    case 'paid_permit':
      return 'accent';
    case 'unpaid_leave':
      return 'warning';
    case 'overtime':
    default:
      return 'default';
  }
}

export function resolveTodayShift(
  shifts: EmployeeShiftRecord[],
  localDate: string,
): { name: string; timeRange: string; isOffDay: boolean } | null {
  const override = shifts.find((s) => s.specific_date === localDate);
  if (override) {
    if (override.is_off_day) {
      return { name: 'Hari Libur (Off)', timeRange: 'Tidak ada jadwal shift', isOffDay: true };
    }
    if (override.shift) {
      return {
        name: override.shift.name,
        timeRange: `${override.shift.start_time.slice(0, 5)} - ${override.shift.end_time.slice(0, 5)}`,
        isOffDay: false,
      };
    }
  }

  const effectiveDefaults = shifts
    .filter((s) => s.effective_date && s.effective_date <= localDate && !s.is_off_day && s.shift)
    .sort((a, b) => (b.effective_date ?? '').localeCompare(a.effective_date ?? ''));

  const active = effectiveDefaults[0];
  if (active?.shift) {
    return {
      name: active.shift.name,
      timeRange: `${active.shift.start_time.slice(0, 5)} - ${active.shift.end_time.slice(0, 5)}`,
      isOffDay: false,
    };
  }

  return null;
}

export function parseDeductionBreakdown(raw: unknown): DeductionBreakdown | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<DeductionBreakdown>;
  if (!Array.isArray(candidate.items)) return null;
  return {
    daily_rate: typeof candidate.daily_rate === 'number' ? candidate.daily_rate : 0,
    items: candidate.items,
    generated_at: typeof candidate.generated_at === 'string' ? candidate.generated_at : '',
  };
}
