import { randomBytes } from 'node:crypto';
import { toLocalDateString } from '@hris/shared';

const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$';

/** Generate a random initial password (returned once upon employee creation). */
export function generateTemporaryPassword(length = 12): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    const b = bytes[i] ?? 0;
    out += PASSWORD_ALPHABET[b % PASSWORD_ALPHABET.length];
  }
  return out;
}

/**
 * Convert a wall-clock date (`YYYY-MM-DD`) and time (`HH:mm` or `HH:mm:ss`)
 * in an IANA timezone (e.g. `Asia/Jakarta`, `Asia/Makassar`, `Asia/Jayapura`)
 * to a UTC ISO-8601 timestamp string.
 */
export function localDateTimeToUtcIso(dateStr: string, timeStr: string, timeZone: string): string {
  const [yStr = '1970', mStr = '1', dStr = '1'] = dateStr.split('-');
  const [hhStr = '0', mmStr = '0', ssStr = '0'] = timeStr.split(':');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const hour = Number(hhStr);
  const minute = Number(mmStr);
  const second = Number(ssStr);

  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  const tzOffsetMs = getTimeZoneOffsetMs(new Date(utcGuess), timeZone);
  const corrected = utcGuess - tzOffsetMs;
  const refinedOffsetMs = getTimeZoneOffsetMs(new Date(corrected), timeZone);
  return new Date(utcGuess - refinedOffsetMs).toISOString();
}

function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);

  const lookup = (type: Intl.DateTimeFormatPartTypes): number => {
    const value = parts.find((p) => p.type === type)?.value ?? '0';
    return Number(value);
  };

  let hour = lookup('hour');
  if (hour === 24) hour = 0;

  const asUtc = Date.UTC(
    lookup('year'),
    lookup('month') - 1,
    lookup('day'),
    hour,
    lookup('minute'),
    lookup('second'),
  );
  return asUtc - date.getTime();
}

/** Add `days` calendar days to an ISO `YYYY-MM-DD` date string. */
export function addDays(dateStr: string, days: number): string {
  const ms = Date.parse(`${dateStr}T00:00:00Z`) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

/** ISO weekday (1=Monday .. 7=Sunday) for an ISO `YYYY-MM-DD` date string. */
export function getIsoWeekday(dateStr: string): number {
  const day = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

/** All `YYYY-MM-DD` dates in `(year, month)` where `month` is 1..12. */
export function getDaysInMonth(year: number, month: number): string[] {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  const dates: string[] = [];
  for (let d = 1; d <= lastDay; d++) {
    dates.push(`${year}-${mm}-${String(d).padStart(2, '0')}`);
  }
  return dates;
}

/** Current local `YYYY-MM-DD` date in the given IANA timezone. */
export function getTodayLocal(timeZone: string, now: Date = new Date()): string {
  return toLocalDateString(now, timeZone);
}
