import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AuthSessionSchema, type BulkImportRowResult } from '@hris/shared';
import { createApp } from '../app';
import { PROFILES, TEST_ENV, UUIDS, createMockClients, signTestJwt } from './test-helpers';

describe('API route contracts & validation', () => {
  it('GET /health and GET /api/health return healthy status', async () => {
    const app = createApp(TEST_ENV, createMockClients());
    for (const path of ['/health', '/api/health']) {
      const res = await app.request(path);
      assert.equal(res.status, 200);
      const body = (await res.json()) as { status: string; service: string };
      assert.equal(body.status, 'ok');
      assert.equal(body.service, 'hris-api');
    }
  });

  it('POST /api/auth/login validates input and supports NIK login via get_login_email', async () => {
    let seenRpcNik: unknown = null;
    let seenEmail: string | null = null;

    const app = createApp(
      TEST_ENV,
      createMockClients({
        onRpc: (fn, args) => {
          if (fn === 'get_login_email') {
            seenRpcNik = args.p_employee_code;
            return { data: 'emp001@karyawan.hris.local', error: null };
          }
          return { data: null, error: null };
        },
        onSignInWithPassword: async ({ email }) => {
          seenEmail = email;
          return {
            data: {
              session: {
                access_token: 'access-tok',
                refresh_token: 'refresh-tok',
                expires_at: 1_900_000_000,
              },
              user: { id: UUIDS.employee },
            },
            error: null,
          };
        },
      }),
    );

    // Validation error on bad identifier
    const badRes = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'x', password: 'secret' }),
    });
    assert.equal(badRes.status, 400);

    // Valid NIK login
    const okRes = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'emp001', password: 'password123' }),
    });
    assert.equal(okRes.status, 200);
    assert.equal(seenRpcNik, 'EMP001');
    assert.equal(seenEmail, 'emp001@karyawan.hris.local');

    const json = (await okRes.json()) as { success: boolean; data: unknown };
    assert.equal(json.success, true);
    const parsedSession = AuthSessionSchema.safeParse(json.data);
    assert.equal(parsedSession.success, true);
  });

  it('POST /api/employees/bulk-import enforces branch_admin region scope and returns per-row results', async () => {
    const branchJwt = await signTestJwt(UUIDS.branchAdmin);

    const app = createApp(
      TEST_ENV,
      createMockClients({
        onQuery: (table, state) => {
          if (table === 'users_profile' && state.op === 'select') {
            const id = state.filters.id as string;
            return { data: PROFILES[id] ?? null, error: null };
          }
          if (table === 'regions') {
            return {
              data: [
                { id: UUIDS.regionA, code: 'JKT', is_active: true },
                { id: UUIDS.regionB, code: 'MKS', is_active: true },
              ],
              error: null,
            };
          }
          if (table === 'work_locations') {
            return {
              data: [{ id: UUIDS.locA, region_id: UUIDS.regionA, name: 'Site Sudirman' }],
              error: null,
            };
          }
          return { data: {}, error: null };
        },
      }),
    );

    const res = await app.request('/api/employees/bulk-import', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${branchJwt}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        rows: [
          {
            employee_code: 'EMP101',
            full_name: 'Karyawan Jakarta',
            region_code: 'JKT',
            work_location_name: 'site sudirman',
          },
          {
            employee_code: 'EMP102',
            full_name: 'Karyawan Makassar',
            region_code: 'MKS',
          },
          {
            employee_code: 'EMP103',
            full_name: 'Site Salah',
            region_code: 'JKT',
            work_location_name: 'Tidak Ada',
          },
        ],
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as { success: boolean; data: BulkImportRowResult[] };
    assert.equal(body.success, true);
    assert.equal(body.data.length, 3);
    assert.equal(body.data[0]?.success, true);
    assert.equal(body.data[1]?.success, false);
    assert.equal(body.data[2]?.success, false);
  });

  it('POST /api/storage/signed-url enforces RBAC & region ownership and blocks path traversal', async () => {
    const empJwt = await signTestJwt(UUIDS.employee);
    const branchJwt = await signTestJwt(UUIDS.branchAdmin);
    const app = createApp(TEST_ENV, createMockClients());

    // Path traversal blocked
    const traversalRes = await app.request('/api/storage/signed-url', {
      method: 'POST',
      headers: { Authorization: `Bearer ${empJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bucket: 'attendance-photos',
        path: `${UUIDS.employee}/../secret.webp`,
      }),
    });
    assert.equal(traversalRes.status, 400);

    // Employee cannot read another employee's photo
    const otherEmpRes = await app.request('/api/storage/signed-url', {
      method: 'POST',
      headers: { Authorization: `Bearer ${empJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bucket: 'attendance-photos',
        path: `${UUIDS.otherEmployee}/2026-11-30/in-123.webp`,
      }),
    });
    assert.equal(otherEmpRes.status, 403);

    // Branch admin cannot read Region B employee photo
    const crossRegionRes = await app.request('/api/storage/signed-url', {
      method: 'POST',
      headers: { Authorization: `Bearer ${branchJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bucket: 'attendance-photos',
        path: `${UUIDS.otherEmployee}/2026-11-30/in-123.webp`,
      }),
    });
    assert.equal(crossRegionRes.status, 403);

    // Branch admin CAN read Region A employee photo
    const allowedRes = await app.request('/api/storage/signed-url', {
      method: 'POST',
      headers: { Authorization: `Bearer ${branchJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bucket: 'attendance-photos',
        path: `${UUIDS.employee}/2026-11-30/in-123.webp`,
      }),
    });
    assert.equal(allowedRes.status, 200);
    const json = (await allowedRes.json()) as { data: { signed_url: string } };
    assert.ok(json.data.signed_url.includes('attendance-photos'));
  });

  it('POST /api/attendances/correction requires notes >= 5 chars and converts region local time', async () => {
    const branchJwt = await signTestJwt(UUIDS.branchAdmin);
    let insertedPayload: Record<string, unknown> | null = null;

    const app = createApp(
      TEST_ENV,
      createMockClients({
        onQuery: (table, state) => {
          if (table === 'users_profile' && state.op === 'select') {
            return { data: PROFILES[state.filters.id as string] ?? null, error: null };
          }
          if (table === 'regions') {
            return { data: { id: UUIDS.regionA, timezone: 'Asia/Makassar' }, error: null };
          }
          if (table === 'attendances' && state.op === 'select') {
            return { data: null, error: null };
          }
          if (table === 'attendances' && state.op === 'insert') {
            insertedPayload = state.payload as Record<string, unknown>;
            return { data: { id: UUIDS.essA, ...insertedPayload }, error: null };
          }
          return { data: null, error: null };
        },
      }),
    );

    // Missing / short notes rejected
    const badRes = await app.request('/api/attendances/correction', {
      method: 'POST',
      headers: { Authorization: `Bearer ${branchJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        employee_id: UUIDS.employee,
        attendance_date: '2026-11-30',
        status: 'present',
        notes: 'abc',
      }),
    });
    assert.equal(badRes.status, 400);

    // Valid correction in WITA (Asia/Makassar, UTC+8)
    const okRes = await app.request('/api/attendances/correction', {
      method: 'POST',
      headers: { Authorization: `Bearer ${branchJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        employee_id: UUIDS.employee,
        attendance_date: '2026-11-30',
        clock_in_time: '08:00',
        clock_out_time: '17:00',
        status: 'present',
        notes: 'Koreksi mesin absen offline',
      }),
    });
    assert.equal(okRes.status, 201);
    assert.equal((insertedPayload as { clock_in_at?: string } | null)?.clock_in_at, '2026-11-30T00:00:00.000Z');
    assert.equal((insertedPayload as { clock_out_at?: string } | null)?.clock_out_at, '2026-11-30T09:00:00.000Z');
  });

  it('Public recruitment endpoints validate CV constraints and accept applications without auth', async () => {
    const app = createApp(
      TEST_ENV,
      createMockClients({
        onQuery: (table, state) => {
          if (table === 'job_postings' && state.op === 'select') {
            return {
              data: {
                id: UUIDS.jobA,
                region_id: UUIDS.regionA,
                status: 'open',
                closes_at: null,
                region: { timezone: 'Asia/Jakarta', is_active: true },
              },
              error: null,
            };
          }
          if (table === 'applicants' && state.op === 'insert') {
            return {
              data: {
                id: UUIDS.essA,
                job_posting_id: UUIDS.jobA,
                region_id: UUIDS.regionA,
                stage: 'applied',
                created_at: '2026-11-30T00:00:00Z',
              },
              error: null,
            };
          }
          return { data: [], error: null };
        },
      }),
    );

    // Reject invalid CV mime type
    const badCvRes = await app.request('/api/recruitment/public/cv-upload-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        file_name: 'cv.exe',
        content_type: 'application/x-msdownload',
        size: 1024,
      }),
    });
    assert.equal(badCvRes.status, 400);

    // Accept valid PDF CV upload URL request
    const okCvRes = await app.request('/api/recruitment/public/cv-upload-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        file_name: 'cv-budi.pdf',
        content_type: 'application/pdf',
        size: 512_000,
      }),
    });
    assert.equal(okCvRes.status, 200);
    const cvJson = (await okCvRes.json()) as { data: { path: string; signed_url: string } };
    assert.ok(cvJson.data.path.startsWith('public/'));

    // Submit public application
    const applyRes = await app.request('/api/recruitment/public/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        job_posting_id: UUIDS.jobA,
        full_name: 'Calon Karyawan',
        nik: '3174012345678901',
        email: 'calon@example.com',
        phone: '081234567890',
        education: 'SMA',
        cv_path: cvJson.data.path,
      }),
    });
    assert.equal(applyRes.status, 201);
  });

  it('CORS preflight allows Idempotency-Key and X-Idempotency-Key headers', async () => {
    const app = createApp(TEST_ENV, createMockClients());
    const preflight = await app.request('/api/attendances/clock-in', {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'Authorization, Content-Type, Idempotency-Key',
      },
    });
    assert.equal(preflight.status, 204);
    const allowed = preflight.headers.get('Access-Control-Allow-Headers') ?? '';
    assert.ok(allowed.includes('Idempotency-Key'));
    assert.ok(allowed.includes('X-Idempotency-Key'));
  });

  it('GET /api/employee-shifts combines specific_date range and active default effective_date in one .or()', async () => {
    const empJwt = await signTestJwt(UUIDS.employee);
    let capturedOrs: string[] = [];

    const app = createApp(
      TEST_ENV,
      createMockClients({
        onQuery: (table, state) => {
          if (table === 'users_profile' && state.op === 'select') {
            return { data: PROFILES[state.filters.id as string] ?? null, error: null };
          }
          if (table === 'employee_shifts') {
            capturedOrs = state.orFilters;
            return { data: [], error: null };
          }
          return { data: [], error: null };
        },
      }),
    );

    const res = await app.request(
      '/api/employee-shifts?date_from=2026-11-30&date_to=2026-11-30',
      { headers: { Authorization: `Bearer ${empJwt}` } },
    );
    assert.equal(res.status, 200);
    assert.equal(capturedOrs.length, 1);
    assert.equal(
      capturedOrs[0],
      'and(specific_date.gte.2026-11-30,specific_date.lte.2026-11-30),effective_date.lte.2026-11-30',
    );
  });
});
