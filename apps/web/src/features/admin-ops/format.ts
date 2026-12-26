import {
  DEFAULT_LOCALE,
  DEFAULT_TIMEZONE,
  toLocalDateString,
  type AttendanceStatus,
  ATTENDANCE_STATUS_LABELS,
} from '@hris/shared';
import { sanitizeDownloadFilename } from '@/lib/safeUrl';

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0];
  const second = parts[1];
  if (!first) return 'KR';
  if (!second) return first.slice(0, 2).toUpperCase();
  return `${first.charAt(0)}${second.charAt(0)}`.toUpperCase();
}

export function formatTimeOnly(iso: string | null | undefined, timeZone: string = DEFAULT_TIMEZONE): string {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return new Intl.DateTimeFormat(DEFAULT_LOCALE, {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export function formatTimeInputValue(iso: string | null | undefined, timeZone: string = DEFAULT_TIMEZONE): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const hh = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hh}:${mm}`;
}

export function formatDateShort(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const parsed = Date.parse(isoDate.length === 10 ? `${isoDate}T00:00:00Z` : isoDate);
  if (Number.isNaN(parsed)) return isoDate;
  return new Intl.DateTimeFormat(DEFAULT_LOCALE, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(parsed));
}

export function formatCurrencyIdr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return '—';
  return new Intl.NumberFormat(DEFAULT_LOCALE, {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatShortShiftTime(time: string | null | undefined): string {
  if (!time) return '--:--';
  return time.slice(0, 5);
}

export function formatAttendanceStatusLabel(status: AttendanceStatus, lateMinutes = 0): string {
  if ((status === 'late' || status === 'late_early_leave') && lateMinutes > 0) {
    return status === 'late' ? `Telat ${lateMinutes}m` : `Telat ${lateMinutes}m & PC`;
  }
  return ATTENDANCE_STATUS_LABELS[status];
}

export function getMonthRange(year: number, month: number): { dateFrom: string; dateTo: string; daysInMonth: number } {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  const ddEnd = String(daysInMonth).padStart(2, '0');
  return {
    dateFrom: `${year}-${mm}-01`,
    dateTo: `${year}-${mm}-${ddEnd}`,
    daysInMonth,
  };
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const safeName = sanitizeDownloadFilename(fileName);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  document.body.appendChild(anchor);
  try {
    anchor.click();
    window.dispatchEvent(new CustomEvent('hris-document-ready', { detail: { blob, name: safeName } }));
  } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

export function getLocalTodayIso(timeZone: string = DEFAULT_TIMEZONE): string {
  return toLocalDateString(new Date(), timeZone);
}

export function getLocalMonthYear(timeZone: string = DEFAULT_TIMEZONE): { year: number; month: number } {
  const iso = getLocalTodayIso(timeZone);
  const [y, m] = iso.split('-').map(Number);
  return {
    year: y || new Date().getFullYear(),
    month: m || new Date().getMonth() + 1,
  };
}

export function formatEmployeeIdentityCode(
  emp: { nik?: string | null; employee_code?: string | null } | null | undefined,
  fallback = '—',
): string {
  if (!emp) return fallback;
  const nik = emp.nik?.trim();
  const code = emp.employee_code?.trim();
  if (nik && code && nik !== code && code !== '-') {
    return `${nik} · ${code}`;
  }
  if (nik && nik !== '-') return nik;
  if (code && code !== '-') return code;
  return fallback;
}

export function formatEmployeeOptionLabel(emp: {
  nik?: string | null;
  employee_code?: string | null;
  full_name: string;
  satker?: { name?: string | null } | null;
  work_location?: { name?: string | null } | null;
}): string {
  const idCode = formatEmployeeIdentityCode(emp, '-');
  const site = emp.satker?.name ?? emp.work_location?.name;
  return site ? `${idCode} — ${emp.full_name} (${site})` : `${idCode} — ${emp.full_name}`;
}

/**
 * Safely extracts a displayable position name from either a plain string
 * or a backend summary object `{ id, code, name }`.
 */
export function formatPositionLabel(
  position: string | { name?: string | null } | null | undefined,
  fallback = '—',
): string {
  if (!position) return fallback;
  if (typeof position === 'string') return position.trim() || fallback;
  return position.name?.trim() || fallback;
}
