import type { LateFineTier } from '@hris/shared';

function slugPrefix(raw: string | null | undefined, fallback: string, maxLen: number): string {
  const cleaned = (raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    return words[0]!.slice(0, maxLen);
  }
  const initials = words.map((w) => w[0] ?? '').join('');
  return (initials.length >= 2 ? initials : cleaned.replace(/\s+/g, '')).slice(0, maxLen);
}

function randomDigits(len: number): string {
  const max = 10 ** len;
  const num = Math.floor(Math.random() * max);
  return String(num).padStart(len, '0');
}

export function generateEmployeeCode(satkerCode?: string | null): string {
  const prefix = slugPrefix(satkerCode, 'EMP', 6);
  return `${prefix}-${randomDigits(4)}`;
}

export function generateSatkerCode(satkerName?: string | null): string {
  const prefix = slugPrefix(satkerName, 'STK', 5);
  return `ST-${prefix}-${randomDigits(2)}`;
}

export function generateShiftCode(shiftName?: string | null, startTime?: string | null): string {
  const prefix = slugPrefix(shiftName, 'SHF', 5);
  const hour = startTime && /^\d{2}/.test(startTime) ? startTime.slice(0, 2) : randomDigits(2);
  return `${prefix}-${hour}`;
}

export function generatePositionCode(positionName?: string | null): string {
  const prefix = slugPrefix(positionName, 'POS', 5);
  return `${prefix}-${randomDigits(2)}`;
}

export interface LateFineTierValidation {
  valid: boolean;
  error: string | null;
}

/**
 * Validates Satker late fine tiers:
 * - Each tier must have integer min_minutes >= 1, amount_idr >= 0.
 * - max_minutes may be null ONLY on the last tier (open-ended >= min_minutes); otherwise integer >= min_minutes.
 * - Sorted ranges must never overlap (next.min_minutes > prev.max_minutes).
 */
export function validateLateFineTiers(tiers: LateFineTier[]): LateFineTierValidation {
  if (tiers.length === 0) return { valid: true, error: null };

  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i]!;
    if (!Number.isInteger(t.min_minutes) || t.min_minutes < 1) {
      return { valid: false, error: `Tier #${i + 1}: Menit minimum harus bilangan bulat ≥ 1.` };
    }
    if (t.max_minutes !== null && (!Number.isInteger(t.max_minutes) || t.max_minutes < t.min_minutes)) {
      return {
        valid: false,
        error: `Tier #${i + 1}: Menit maksimum (${t.max_minutes}) harus ≥ menit minimum (${t.min_minutes}).`,
      };
    }
    if (!Number.isInteger(t.amount_idr) || t.amount_idr < 0) {
      return { valid: false, error: `Tier #${i + 1}: Nominal denda harus bilangan bulat ≥ 0.` };
    }
  }

  const sorted = [...tiers].sort((a, b) => a.min_minutes - b.min_minutes);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const curr = sorted[i]!;
    if (prev.max_minutes === null) {
      return {
        valid: false,
        error: `Tier rentang terbuka (≥ ${prev.min_minutes} mnt) hanya boleh berada di posisi terakhir.`,
      };
    }
    if (curr.min_minutes <= prev.max_minutes) {
      const currMaxLabel = curr.max_minutes === null ? '∞' : String(curr.max_minutes);
      return {
        valid: false,
        error: `Rentang menit tumpang tindih antara ${prev.min_minutes}–${prev.max_minutes} mnt dan ${curr.min_minutes}–${currMaxLabel} mnt.`,
      };
    }
  }

  return { valid: true, error: null };
}
