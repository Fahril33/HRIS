/**
 * NIK = employee_code (Nomor Induk Karyawan). Allowed: letters, digits, dot, dash, underscore.
 * 3–32 chars. Normalised to uppercase without surrounding spaces.
 */
export const NIK_REGEX = /^[A-Za-z0-9._-]{3,32}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeNik(nik: string): string {
  return nik.trim().toUpperCase();
}

export function isNik(value: string): boolean {
  return NIK_REGEX.test(value.trim());
}

export function isEmail(value: string): boolean {
  return EMAIL_REGEX.test(value.trim());
}

/** Identifier on the login form: email if it contains '@', otherwise NIK. */
export function detectLoginIdentifier(identifier: string): 'email' | 'nik' {
  return identifier.includes('@') ? 'email' : 'nik';
}

/** Synthetic internal Auth email for field employees without an active email. */
export function buildInternalEmail(nik: string, domain: string): string {
  const local = normalizeNik(nik)
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  return `${local}@${domain.replace(/^@/, '').toLowerCase()}`;
}
