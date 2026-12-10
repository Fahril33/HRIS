import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../app';
import { extractBearerToken, regionScope, verifySupabaseJwt } from '../middleware/auth';
import {
  PROFILES,
  TEST_ENV,
  TEST_JWT_SECRET,
  UUIDS,
  createMockClients,
  signTestJwt,
} from './test-helpers';
import type { AuthContext } from '../types/hono';

function makeAuthCtx(role: 'super_admin' | 'branch_admin' | 'employee', regionId: string | null): AuthContext {
  return {
    userId: UUIDS.branchAdmin,
    accessToken: 'tok',
    profile: {
      id: UUIDS.branchAdmin,
      employee_code: 'U001',
      full_name: 'Tester',
      email: null,
      role,
      region_id: regionId,
      work_location_id: null,
      is_active: true,
    },
    requestMeta: { locale: 'id-ID', timezone: 'Asia/Jakarta', language: 'id' },
  };
}

describe('Auth JWT verification & middleware guards', () => {
  it('extractBearerToken parses valid bearer headers and rejects invalid ones', () => {
    assert.equal(extractBearerToken('Bearer abc.def.ghi'), 'abc.def.ghi');
    assert.equal(extractBearerToken('bearer  my-token '), 'my-token');
    assert.equal(extractBearerToken('Basic abc'), null);
    assert.equal(extractBearerToken('Bearer '), null);
    assert.equal(extractBearerToken(undefined), null);
  });

  it('verifySupabaseJwt accepts valid HS256 token and rejects bad secret or expired token', async () => {
    const valid = await signTestJwt(UUIDS.employee);
    const sub = await verifySupabaseJwt(valid, TEST_JWT_SECRET);
    assert.equal(sub, UUIDS.employee);

    await assert.rejects(() => verifySupabaseJwt(valid, 'wrong-secret-key-for-testing-only-123'));

    const expired = await signTestJwt(UUIDS.employee, { expiresIn: '-10s' });
    await assert.rejects(() => verifySupabaseJwt(expired, TEST_JWT_SECRET));

    const badSub = await signTestJwt('not-a-uuid');
    await assert.rejects(() => verifySupabaseJwt(badSub, TEST_JWT_SECRET));
  });

  it('requireAuth rejects missing token, invalid token, missing profile, and inactive profile', async () => {
    const app = createApp(
      TEST_ENV,
      createMockClients({
        profiles: {
          ...PROFILES,
          [UUIDS.otherEmployee]: { ...PROFILES[UUIDS.otherEmployee]!, is_active: false },
        },
      }),
    );

    const noAuthRes = await app.request('/api/auth/me');
    assert.equal(noAuthRes.status, 401);

    const badTokenRes = await app.request('/api/auth/me', {
      headers: { Authorization: 'Bearer invalid.jwt.token' },
    });
    assert.equal(badTokenRes.status, 401);

    const unknownUserJwt = await signTestJwt('99999999-9999-4999-8999-999999999999');
    const missingProfileRes = await app.request('/api/auth/me', {
      headers: { Authorization: `Bearer ${unknownUserJwt}` },
    });
    assert.equal(missingProfileRes.status, 401);

    const inactiveJwt = await signTestJwt(UUIDS.otherEmployee);
    const inactiveRes = await app.request('/api/auth/me', {
      headers: { Authorization: `Bearer ${inactiveJwt}` },
    });
    assert.equal(inactiveRes.status, 403);
  });

  it('requireRole enforces RBAC across employee, branch_admin, and super_admin', async () => {
    const app = createApp(TEST_ENV, createMockClients());
    const empJwt = await signTestJwt(UUIDS.employee);
    const branchJwt = await signTestJwt(UUIDS.branchAdmin);
    const superJwt = await signTestJwt(UUIDS.superAdmin);

    // Employee cannot list all employees or view audit logs
    const empListRes = await app.request('/api/employees', {
      headers: { Authorization: `Bearer ${empJwt}` },
    });
    assert.equal(empListRes.status, 403);

    // Branch admin cannot access super_admin-only routes (audit-logs, create region, finalize deductions)
    const branchAuditRes = await app.request('/api/audit-logs', {
      headers: { Authorization: `Bearer ${branchJwt}` },
    });
    assert.equal(branchAuditRes.status, 403);

    const branchFinalizeRes = await app.request('/api/deductions/finalize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${branchJwt}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ period_month: 11, period_year: 2026 }),
    });
    assert.equal(branchFinalizeRes.status, 403);

    // Super admin can access audit-logs
    const superAuditRes = await app.request('/api/audit-logs', {
      headers: { Authorization: `Bearer ${superJwt}` },
    });
    assert.equal(superAuditRes.status, 200);
  });

  it('regionScope locks branch_admin to own region and keeps super_admin unrestricted', () => {
    const superAuth = makeAuthCtx('super_admin', null);
    assert.deepEqual(regionScope(superAuth), { ok: true, regionId: null });
    assert.deepEqual(regionScope(superAuth, UUIDS.regionB), { ok: true, regionId: UUIDS.regionB });

    const branchAuth = makeAuthCtx('branch_admin', UUIDS.regionA);
    assert.deepEqual(regionScope(branchAuth), { ok: true, regionId: UUIDS.regionA });
    assert.deepEqual(regionScope(branchAuth, UUIDS.regionA), { ok: true, regionId: UUIDS.regionA });

    const crossRegion = regionScope(branchAuth, UUIDS.regionB);
    assert.equal(crossRegion.ok, false);
  });
});
