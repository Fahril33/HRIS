import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAuthFailures,
  evaluatePasswordStrength,
  getAuthLockoutRemainingSeconds,
  recordAuthFailure,
  resolveSafePostLoginPath,
  stripInvisibleControlChars,
} from '@/core/auth/authSecurity';

describe('authSecurity — Login, Register & Redirect Protection', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('strips null bytes, control chars, zero-width spaces, and Unicode bidi overrides', () => {
    const poisoned = '\uFEFFuser\u200B\u202E@company.test\u0000\n';
    expect(stripInvisibleControlChars(poisoned)).toBe('user@company.test');
  });

  it('rejects weak, common, whitespace-padded, >72-byte, and personal-info passwords', () => {
    expect(evaluatePasswordStrength('        ').isAcceptable).toBe(false);
    expect(evaluatePasswordStrength('  abc12  ').isAcceptable).toBe(false);
    expect(evaluatePasswordStrength('12345678').isAcceptable).toBe(false);
    expect(evaluatePasswordStrength('password123').isAcceptable).toBe(false);
    expect(evaluatePasswordStrength('abcdefghij').isAcceptable).toBe(false); // no digits
    expect(evaluatePasswordStrength('9876543210').isAcceptable).toBe(false); // no letters
    expect(
      evaluatePasswordStrength('7271010101950001a', { nik: '7271010101950001' }).isAcceptable,
    ).toBe(false);
    expect(
      evaluatePasswordStrength('ahmadfauzi2026', { email: 'ahmadfauzi@company.test' }).isAcceptable,
    ).toBe(false);
    // 25 four-byte emojis = 100 UTF-8 bytes > 72 byte bcrypt limit
    expect(evaluatePasswordStrength('🔐'.repeat(25)).isAcceptable).toBe(false);

    const strong = evaluatePasswordStrength('KaryaPalu#2026!');
    expect(strong.isAcceptable).toBe(true);
    expect(strong.score).toBe(4);
    expect(strong.label).toBe('Kuat');
  });

  it('blocks open redirects, protocol-relative URLs, encoded slashes, and cross-role targets', () => {
    expect(resolveSafePostLoginPath('employee', { pathname: '//evil.com' })).toBe('/m/absen');
    expect(resolveSafePostLoginPath('employee', { pathname: 'https://evil.com/m/absen' })).toBe(
      '/m/absen',
    );
    expect(resolveSafePostLoginPath('employee', { pathname: '/\\evil.com' })).toBe('/m/absen');
    expect(resolveSafePostLoginPath('employee', { pathname: '/%2f%2fevil.com' })).toBe('/m/absen');
    expect(resolveSafePostLoginPath('employee', { pathname: '/admin/dashboard' })).toBe('/m/absen');
    expect(resolveSafePostLoginPath('super_admin', { pathname: '/m/absen' })).toBe(
      '/admin/dashboard',
    );
    expect(resolveSafePostLoginPath('super_admin', { pathname: '/login' })).toBe(
      '/admin/dashboard',
    );
    expect(resolveSafePostLoginPath('super_admin', { pathname: '/register' })).toBe(
      '/admin/dashboard',
    );

    // Valid same-role internal routes preserve safe query strings
    expect(
      resolveSafePostLoginPath('super_admin', {
        pathname: '/admin/rekap',
        search: '?needs_review=true',
      }),
    ).toBe('/admin/rekap?needs_review=true');
    expect(resolveSafePostLoginPath('employee', { pathname: '/m/ess', search: '?tab=riwayat' })).toBe(
      '/m/ess?tab=riwayat',
    );
  });

  it('enforces progressive brute-force cooldown and clears on success', () => {
    const baseNow = 1_700_000_000_000;
    for (let i = 1; i <= 4; i++) {
      expect(recordAuthFailure('login', { now: baseNow })).toBe(0);
    }
    // 5th consecutive failure triggers 30s cooldown
    expect(recordAuthFailure('login', { now: baseNow })).toBe(30);
    expect(getAuthLockoutRemainingSeconds('login', baseNow + 10_000)).toBe(20);

    // 8th failure escalates to 120s
    recordAuthFailure('login', { now: baseNow });
    recordAuthFailure('login', { now: baseNow });
    expect(recordAuthFailure('login', { now: baseNow })).toBe(120);

    // Server 429 Retry-After takes effect immediately
    expect(recordAuthFailure('register', { serverRetryAfterSeconds: 90, now: baseNow })).toBe(90);

    clearAuthFailures('login');
    expect(getAuthLockoutRemainingSeconds('login', baseNow)).toBe(0);
  });
});
