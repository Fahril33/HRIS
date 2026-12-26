import { DEFAULT_LOCALE, DEFAULT_TIMEZONE } from '@hris/shared';
import { ApiClientError } from '@/core/connection/apiClient';

export const MONTH_NAMES_ID = [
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
] as const;

export const MONTH_OPTIONS = MONTH_NAMES_ID.map((label, idx) => ({
  value: String(idx + 1),
  label,
}));

export function getYearOptions(centerYear = new Date().getFullYear()): Array<{ value: string; label: string }> {
  const start = Math.min(2024, centerYear - 2);
  const end = Math.max(centerYear + 1, 2027);
  const items: Array<{ value: string; label: string }> = [];
  for (let y = end; y >= start; y -= 1) {
    items.push({ value: String(y), label: String(y) });
  }
  return items;
}

export function formatPeriodLabel(month: number, year: number): string {
  const name = MONTH_NAMES_ID[month - 1] ?? `Bulan ${month}`;
  return `${name} ${year}`;
}

export function formatRupiah(amount: number | null | undefined, options?: { signed?: boolean }): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num) || num === 0) {
    return 'Rp 0';
  }
  const absFormatted = new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 0,
  }).format(Math.abs(Math.round(num)));

  if (num < 0) {
    return `-Rp ${absFormatted}`;
  }
  if (options?.signed && num > 0) {
    return `+Rp ${absFormatted}`;
  }
  return `Rp ${absFormatted}`;
}

export function formatDateId(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const parsed = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat(DEFAULT_LOCALE, {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export function formatDateRangeId(startDate: string, endDate: string): string {
  if (startDate === endDate) {
    return formatDateId(startDate);
  }
  const s = new Date(`${startDate.slice(0, 10)}T00:00:00Z`);
  const e = new Date(`${endDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return `${startDate} – ${endDate}`;
  }
  if (s.getUTCFullYear() === e.getUTCFullYear() && s.getUTCMonth() === e.getUTCMonth()) {
    const startDay = String(s.getUTCDate()).padStart(2, '0');
    return `${startDay}–${formatDateId(endDate)}`;
  }
  return `${formatDateId(startDate)} – ${formatDateId(endDate)}`;
}

function resolveDisplayTimezone(timeZone?: string): string {
  if (timeZone) return timeZone;
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (detected) return detected;
  } catch {
    // Fallback to DEFAULT_TIMEZONE when Intl is unavailable.
  }
  return DEFAULT_TIMEZONE;
}

export function formatDateTimeId(isoTimestamp: string | null | undefined, timeZone?: string): string {
  if (!isoTimestamp) return '—';
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return isoTimestamp;
  return new Intl.DateTimeFormat(DEFAULT_LOCALE, {
    timeZone: resolveDisplayTimezone(timeZone),
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(parsed);
}

export function getErrorMessage(err: unknown, fallback = 'Terjadi kesalahan saat memproses permintaan.'): string {
  if (err instanceof ApiClientError) {
    if (err.details && typeof err.details === 'object' && !Array.isArray(err.details)) {
      const detailEntries = Object.entries(err.details as Record<string, unknown>).filter(
        ([, v]) => typeof v === 'string' && v.trim().length > 0,
      );
      if (detailEntries.length > 0) {
        const [, firstMsg] = detailEntries[0]!;
        return String(firstMsg);
      }
    }
    return err.message;
  }
  if (err && typeof err === 'object' && 'issues' in err && Array.isArray((err as { issues: unknown[] }).issues)) {
    const firstIssue = (err as { issues: Array<{ message?: string }> }).issues[0];
    if (firstIssue?.message) {
      return firstIssue.message;
    }
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

export function getFileNameFromPath(path: string | null | undefined): string {
  if (!path) return '';
  const parts = path.split('/');
  return parts[parts.length - 1] ?? path;
}
