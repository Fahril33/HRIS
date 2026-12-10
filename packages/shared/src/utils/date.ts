import { DEFAULT_LOCALE } from '../constants/timezones';

/** `HH:mm` or `HH:mm:ss` -> minutes since midnight. */
export function timeToMinutes(time: string): number {
  const [h = '0', m = '0'] = time.split(':');
  return Number(h) * 60 + Number(m);
}

/**
 * Hours between two `HH:mm` times. If end <= start the span crosses midnight.
 * Rounded to 2 decimals (matches NUMERIC(5,2) in ess_requests.total_hours).
 */
export function calcOvertimeHours(startTime: string, endTime: string): number {
  const start = timeToMinutes(startTime);
  let end = timeToMinutes(endTime);
  if (end <= start) end += 24 * 60;
  return Math.round(((end - start) / 60) * 100) / 100;
}

/** Inclusive number of calendar days between two `YYYY-MM-DD` dates. */
export function daysBetweenInclusive(startDate: string, endDate: string): number {
  const s = Date.parse(`${startDate}T00:00:00Z`);
  const e = Date.parse(`${endDate}T00:00:00Z`);
  return Math.floor((e - s) / 86_400_000) + 1;
}

/** Local date `YYYY-MM-DD` of an instant in a given IANA timezone. */
export function toLocalDateString(date: Date, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function formatDateTimeLocal(date: Date, timeZone: string, locale = DEFAULT_LOCALE): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

/** Days from `today` until `date` (both `YYYY-MM-DD`). Negative if past. */
export function daysUntil(date: string, today: string): number {
  return daysBetweenInclusive(today, date) - 1;
}

export const ISO_DATE_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
