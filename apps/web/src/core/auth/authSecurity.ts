import { isAdminRole, type UserRole } from '@hris/shared';

/**
 * Strips ASCII control characters, zero-width characters, and Unicode bidi
 * override characters that can be abused for spoofing or injection payloads.
 */
// eslint-disable-next-line no-control-regex
const INVISIBLE_OR_CONTROL_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;

export function stripInvisibleControlChars(value: string): string {
  return value.replace(INVISIBLE_OR_CONTROL_RE, '');
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

const COMMON_WEAK_PASSWORDS = new Set([
  '12345678',
  '123456789',
  '1234567890',
  '00000000',
  '11111111',
  '87654321',
  'password',
  'password1',
  'password123',
  'qwerty123',
  'qwertyui',
  'admin123',
  'admin1234',
  'indonesia',
  'absensipro',
  'yudhanusantara',
]);

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Sangat Lemah' | 'Lemah' | 'Cukup' | 'Kuat';
  isAcceptable: boolean;
  reason?: string;
}

/**
 * Evaluates password strength and enforces concrete hygiene rules for
 * self-registration / password updates (length, byte limit, mixed classes,
 * common-password denylist, and no personal NIK/email reuse).
 */
export function evaluatePasswordStrength(
  password: string,
  context?: { email?: string; nik?: string },
): PasswordStrengthResult {
  const trimmed = password.trim();
  if (trimmed.length < 8) {
    return {
      score: 0,
      label: 'Sangat Lemah',
      isAcceptable: false,
      reason: 'Kata sandi minimal 8 karakter (spasi di awal/akhir tidak dihitung).',
    };
  }
  if (utf8ByteLength(password) > 72) {
    return {
      score: 0,
      label: 'Sangat Lemah',
      isAcceptable: false,
      reason: 'Kata sandi maksimal 72 byte.',
    };
  }

  const lower = trimmed.toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(lower) || /^(.)\1{7,}$/.test(trimmed)) {
    return {
      score: 1,
      label: 'Lemah',
      isAcceptable: false,
      reason: 'Kata sandi terlalu umum atau mudah ditebak. Gunakan kombinasi yang lebih unik.',
    };
  }

  const cleanNik = context?.nik?.replace(/\s+/g, '').toLowerCase();
  if (cleanNik && cleanNik.length >= 6 && lower.includes(cleanNik)) {
    return {
      score: 1,
      label: 'Lemah',
      isAcceptable: false,
      reason: 'Kata sandi tidak boleh mengandung NIK Anda.',
    };
  }

  const emailLocal = context?.email?.trim().toLowerCase().split('@')[0];
  if (emailLocal && emailLocal.length >= 4 && lower.includes(emailLocal)) {
    return {
      score: 1,
      label: 'Lemah',
      isAcceptable: false,
      reason: 'Kata sandi tidak boleh mengandung bagian dari alamat email Anda.',
    };
  }

  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9\s]/.test(password);

  if (!(hasLower || hasUpper) || !hasDigit) {
    return {
      score: 1,
      label: 'Lemah',
      isAcceptable: false,
      reason: 'Kata sandi harus menggabungkan minimal huruf dan angka.',
    };
  }

  let points = 1;
  if (trimmed.length >= 10) points += 1;
  if (hasLower && hasUpper) points += 1;
  if (hasSymbol || trimmed.length >= 14) points += 1;

  const clamped = Math.min(4, Math.max(2, points)) as 2 | 3 | 4;
  return {
    score: clamped,
    label: clamped >= 4 ? 'Kuat' : clamped === 3 ? 'Cukup' : 'Cukup',
    isAcceptable: true,
  };
}

/**
 * Strictly validates post-login redirect targets to prevent open redirects,
 * protocol-relative URLs, backslash bypasses, and cross-role landing.
 */
export function resolveSafePostLoginPath(
  role: UserRole,
  fromState: { pathname?: string; search?: string } | null | undefined,
): string {
  const defaultTarget = isAdminRole(role) ? '/admin/dashboard' : '/m/absen';
  const rawPath = fromState?.pathname;
  if (typeof rawPath !== 'string') return defaultTarget;

  const cleaned = stripInvisibleControlChars(rawPath).trim();
  if (
    !cleaned.startsWith('/') ||
    cleaned.startsWith('//') ||
    cleaned.includes('\\') ||
    cleaned.includes('://') ||
    /%2f|%5c|%00/i.test(cleaned) ||
    cleaned === '/login' ||
    cleaned === '/register' ||
    cleaned.startsWith('/karir')
  ) {
    return defaultTarget;
  }

  const isAllowedForRole = isAdminRole(role)
    ? cleaned.startsWith('/admin')
    : cleaned.startsWith('/m');
  if (!isAllowedForRole) return defaultTarget;

  const rawSearch = fromState?.search;
  const safeSearch =
    typeof rawSearch === 'string' &&
    rawSearch.startsWith('?') &&
    !rawSearch.includes('\\') &&
    !/%00/i.test(rawSearch)
      ? stripInvisibleControlChars(rawSearch)
      : '';

  return `${cleaned}${safeSearch}`;
}

/**
 * Progressive client-side brute-force guard stored in sessionStorage.
 * Works alongside server-side rate limiting (HTTP 429) to deter rapid guessing.
 */
const AUTH_GUARD_PREFIX = 'hris:auth-guard:v1:';

interface AuthGuardState {
  failures: number;
  lockedUntil: number;
}

function readGuardState(scope: string): AuthGuardState {
  if (typeof window === 'undefined') return { failures: 0, lockedUntil: 0 };
  try {
    const raw = window.sessionStorage.getItem(`${AUTH_GUARD_PREFIX}${scope}`);
    if (!raw) return { failures: 0, lockedUntil: 0 };
    const parsed = JSON.parse(raw) as Partial<AuthGuardState>;
    return {
      failures: typeof parsed.failures === 'number' && parsed.failures >= 0 ? parsed.failures : 0,
      lockedUntil: typeof parsed.lockedUntil === 'number' ? parsed.lockedUntil : 0,
    };
  } catch {
    return { failures: 0, lockedUntil: 0 };
  }
}

function writeGuardState(scope: string, state: AuthGuardState): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(`${AUTH_GUARD_PREFIX}${scope}`, JSON.stringify(state));
  } catch {
    // Ignore restricted storage environments.
  }
}

export function getAuthLockoutRemainingSeconds(scope: string, now = Date.now()): number {
  const state = readGuardState(scope);
  if (state.lockedUntil <= now) return 0;
  return Math.ceil((state.lockedUntil - now) / 1000);
}

export function recordAuthFailure(
  scope: string,
  options?: { serverRetryAfterSeconds?: number; now?: number },
): number {
  const now = options?.now ?? Date.now();
  const prev = readGuardState(scope);
  const failures = prev.failures + 1;

  let cooldownSeconds = 0;
  if (options?.serverRetryAfterSeconds && options.serverRetryAfterSeconds > 0) {
    cooldownSeconds = Math.min(600, Math.ceil(options.serverRetryAfterSeconds));
  } else if (failures >= 10) {
    cooldownSeconds = 300; // 5 minutes
  } else if (failures >= 8) {
    cooldownSeconds = 120; // 2 minutes
  } else if (failures >= 5) {
    cooldownSeconds = 30; // 30 seconds
  }

  const lockedUntil = cooldownSeconds > 0 ? Math.max(prev.lockedUntil, now + cooldownSeconds * 1000) : prev.lockedUntil;
  writeGuardState(scope, { failures, lockedUntil });
  return lockedUntil > now ? Math.ceil((lockedUntil - now) / 1000) : 0;
}

export function clearAuthFailures(scope: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(`${AUTH_GUARD_PREFIX}${scope}`);
  } catch {
    // Ignore restricted storage environments.
  }
}
