import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../app';
import { PROFILES, TEST_ENV, UUIDS, createMockClients, signTestJwt } from './test-helpers';

describe('API feature endpoints coverage', () => {
  it('Auth endpoints: PATCH /api/auth/me updates phone only and POST /api/auth/change-password validates confirm_password', async () => {
    const empJwt = await signTestJwt(UUIDS.employee);
    let updatedPhone: unknown = null;

    const app = createApp(
      TEST_ENV,
      createMockClients({
        onQuery: (table, state) => {
          if (table === 'users_profile' && state.op === 'select') {
            return { data: PROFILES[state.filters.id as string] ?? null, error: null };
          }
          if (table === 'users_profile' && state.op === 'update') {
            updatedPhone = (state.payload as { phone?: string | null })?.phone;
            return { data: { ...PROFILES[UUIDS.employee], phone: updatedPhone }, error: null };
          }
          return { data: null, error: null };
        },
      }),
    );

    const patchRes = await app.request('/api/auth/me', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${empJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '081234567890' }),
    });
    assert.equal(patchRes.status, 200);
    assert.equal(updatedPhone, '081234567890');

    const badPwdRes = await app.request('/api/auth/change-password', {
      method: 'POST',
      headers: { Authorization: `Bearer ${empJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ new_password: 'Password123!', confirm_password: 'Different123!' }),
    });
    assert.equal(badPwdRes.status, 400);

    const okPwdRes = await app.request('/api/auth/change-password', {
      method: 'POST',
      headers: { Authorization: `Bearer ${empJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ new_password: 'Password123!', confirm_password: 'Password123!' }),
    });
    assert.equal(okPwdRes.status, 200);
  });

  it('Employee management: POST /api/employees creates synthetic auth_email and returns generated password once', async () => {
    const branchJwt = await signTestJwt(UUIDS.branchAdmin);
    let createdAuthEmail = '';

    const app = createApp(
      TEST_ENV,
      createMockClients({
        onQuery: (table, state) => {
          if (table === 'users_profile' && state.op === 'select') {
            return { data: PROFILES[state.filters.id as string] ?? null, error: null };
          }
          if (table === 'work_locations' && state.op === 'select') {
            return { data: { id: UUIDS.locA, region_id: UUIDS.regionA }, error: null };
          }
          if (table === 'users_profile' && state.op === 'insert') {
            return { data: { id: UUIDS.otherEmployee, ...(state.payload as object) }, error: null };
          }
          return { data: null, error: null };
        },
        onAdminCreateUser: async (opts) => {
          createdAuthEmail = opts.email;
          return { data: { user: { id: UUIDS.otherEmployee } }, error: null };
        },
      }),
    );

    const createRes = await app.request('/api/employees', {
      method: 'POST',
      headers: { Authorization: `Bearer ${branchJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        employee_code: 'jkt999',
        full_name: 'Karyawan Baru',
        role: 'employee',
        region_id: UUIDS.regionA,
      }),
    });
    assert.equal(createRes.status, 201);
    assert.equal(createdAuthEmail, 'jkt999@karyawan.hris.local');
    const body = (await createRes.json()) as { data: { generated_password?: string } };
    assert.ok(body.data.generated_password && body.data.generated_password.length >= 8);
  });

  it('Master endpoints: regions require super_admin for writes; work_locations & shifts respect branch_admin region scope', async () => {
    const branchJwt = await signTestJwt(UUIDS.branchAdmin);
    const superJwt = await signTestJwt(UUIDS.superAdmin);

    const app = createApp(
      TEST_ENV,
      createMockClients({
        onQuery: (table, state) => {
          if (table === 'users_profile' && state.op === 'select') {
            return { data: PROFILES[state.filters.id as string] ?? null, error: null };
          }
          if (state.op === 'insert') {
            return { data: { id: UUIDS.locA, ...(state.payload as object) }, error: null };
          }
          return { data: [], error: null };
        },
      }),
    );

    const branchRegionCreate = await app.request('/api/regions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${branchJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'NEW', name: 'Wilayah Baru', timezone: 'Asia/Jakarta' }),
    });
    assert.equal(branchRegionCreate.status, 403);

    const superRegionCreate = await app.request('/api/regions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${superJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'NEW', name: 'Wilayah Baru', timezone: 'Asia/Jakarta' }),
    });
    assert.equal(superRegionCreate.status, 201);

    const crossRegionSite = await app.request('/api/work-locations', {
      method: 'POST',
      headers: { Authorization: `Bearer ${branchJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        region_id: UUIDS.regionB,
        name: 'Site Makassar',
        latitude: -5.14,
        longitude: 119.43,
        radius_meters: 100,
      }),
    });
    assert.equal(crossRegionSite.status, 403);

    const ownRegionShift = await app.request('/api/shifts', {
      method: 'POST',
      headers: { Authorization: `Bearer ${branchJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        region_id: UUIDS.regionA,
        name: 'Shift Malam',
        start_time: '22:00',
        end_time: '06:00',
        is_overnight: true,
      }),
    });
    assert.equal(ownRegionShift.status, 201);
  });

  it('Attendance KPI, server-time, and clock-in / clock-out RPC forwarding + error mapping', async () => {
    const empJwt = await signTestJwt(UUIDS.employee);
    const branchJwt = await signTestJwt(UUIDS.branchAdmin);

    const app = createApp(
      TEST_ENV,
      createMockClients({
        onQuery: (table, state) => {
          if (table === 'users_profile' && state.op === 'select') {
            if (state.filters.id) return { data: PROFILES[state.filters.id as string] ?? null, error: null };
            return { data: [], error: null, count: 10 };
          }
          if (table === 'regions') {
            return { data: { id: UUIDS.regionA, timezone: 'Asia/Jakarta' }, error: null };
          }
          if (table === 'attendances') {
            return {
              data: [
                { status: 'present', is_outside_radius: false },
                { status: 'late', is_outside_radius: true },
                { status: 'alpha', is_outside_radius: false },
              ],
              error: null,
            };
          }
          return { data: [], error: null };
        },
        onRpc: (fn, args) => {
          if (fn === 'get_server_time') {
            return {
              data: {
                server_time: '2026-11-30T01:00:00Z',
                local_time: '2026-11-30T08:00:00',
                local_date: '2026-11-30',
                timezone: 'Asia/Jakarta',
              },
              error: null,
            };
          }
          if (fn === 'submit_clock_in') {
            if (Number(args.p_lat) < -6.25) {
              return { data: null, error: { message: 'OUTSIDE_RADIUS', code: 'P0001' } };
            }
            return {
              data: {
                attendance_id: UUIDS.essA,
                attendance_date: '2026-11-30',
                server_time: '2026-11-30T01:00:00Z',
                local_time: '2026-11-30T08:00:00',
                timezone: 'Asia/Jakarta',
                status: 'present',
                late_minutes: 0,
                early_leave_minutes: 0,
                distance_m: 12,
                is_outside_radius: false,
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
      }),
    );

    const kpiRes = await app.request('/api/attendances/kpi?date=2026-11-30', {
      headers: { Authorization: `Bearer ${branchJwt}` },
    });
    assert.equal(kpiRes.status, 200);
    const kpiJson = (await kpiRes.json()) as { data: { total_employees: number; present: number; late: number; alpha: number; outside_radius: number; not_yet_clocked_in: number } };
    assert.equal(kpiJson.data.total_employees, 10);
    assert.equal(kpiJson.data.present, 1);
    assert.equal(kpiJson.data.late, 1);
    assert.equal(kpiJson.data.alpha, 1);
    assert.equal(kpiJson.data.outside_radius, 1);
    assert.equal(kpiJson.data.not_yet_clocked_in, 7);

    const stRes = await app.request('/api/attendances/server-time', {
      headers: { Authorization: `Bearer ${empJwt}` },
    });
    assert.equal(stRes.status, 200);

    const outsideRes = await app.request('/api/attendances/clock-in', {
      method: 'POST',
      headers: { Authorization: `Bearer ${empJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lat: -6.3,
        lng: 106.845,
        accuracy_m: 10,
        photo_path: `${UUIDS.employee}/2026-11-30/in.webp`,
      }),
    });
    assert.equal(outsideRes.status, 400);
    const outsideErr = (await outsideRes.json()) as { error: { code: string; message: string } };
    assert.equal(outsideErr.error.code, 'BAD_REQUEST');
    assert.match(outsideErr.error.message, /luar radius/i);

    const okInRes = await app.request('/api/attendances/clock-in', {
      method: 'POST',
      headers: { Authorization: `Bearer ${empJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lat: -6.2088,
        lng: 106.8456,
        accuracy_m: 10,
        photo_path: `${UUIDS.employee}/2026-11-30/in.webp`,
      }),
    });
    assert.equal(okInRes.status, 201);
  });

  it('ESS workflow: submit overtime, review approve/reject, and employee cancel', async () => {
    const empJwt = await signTestJwt(UUIDS.employee);
    const branchJwt = await signTestJwt(UUIDS.branchAdmin);

    const app = createApp(
      TEST_ENV,
      createMockClients({
        onQuery: (table, state) => {
          if (table === 'users_profile' && state.op === 'select') {
            return { data: PROFILES[state.filters.id as string] ?? null, error: null };
          }
          if (table === 'ess_requests' && state.op === 'insert') {
            return { data: { id: UUIDS.essA, ...(state.payload as object), status: 'pending' }, error: null };
          }
          if (table === 'ess_requests' && state.op === 'select') {
            return {
              data: { id: UUIDS.essA, employee_id: UUIDS.employee, region_id: UUIDS.regionA, status: 'pending' },
              error: null,
            };
          }
          if (table === 'ess_requests' && state.op === 'update') {
            return {
              data: { id: UUIDS.essA, employee_id: UUIDS.employee, region_id: UUIDS.regionA, ...(state.payload as object) },
              error: null,
            };
          }
          return { data: null, error: null };
        },
      }),
    );

    const submitRes = await app.request('/api/ess', {
      method: 'POST',
      headers: { Authorization: `Bearer ${empJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'overtime',
        start_date: '2026-11-30',
        end_date: '2026-11-30',
        start_time: '18:00',
        end_time: '21:00',
        reason: 'Lembur instalasi CCTV site',
      }),
    });
    assert.equal(submitRes.status, 201);

    const rejectShortNotes = await app.request(`/api/ess/${UUIDS.essA}/review`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${branchJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'rejected', review_notes: 'no' }),
    });
    assert.equal(rejectShortNotes.status, 400);

    const approveRes = await app.request(`/api/ess/${UUIDS.essA}/review`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${branchJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'approved', review_notes: 'Disetujui koordinator' }),
    });
    assert.equal(approveRes.status, 200);

    const cancelRes = await app.request(`/api/ess/${UUIDS.essA}/cancel`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${empJwt}` },
    });
    assert.equal(cancelRes.status, 200);
  });

  it('Deductions: blocks adjustment on finalized period and generates draft calculations', async () => {
    const branchJwt = await signTestJwt(UUIDS.branchAdmin);
    const superJwt = await signTestJwt(UUIDS.superAdmin);
    let currentStatus: 'draft' | 'finalized' = 'finalized';

    const app = createApp(
      TEST_ENV,
      createMockClients({
        onQuery: (table, state) => {
          if (table === 'users_profile' && state.op === 'select') {
            if (state.filters.id) return { data: PROFILES[state.filters.id as string] ?? null, error: null };
            return {
              data: [{ id: UUIDS.employee, region_id: UUIDS.regionA, base_salary: 5_200_000 }],
              error: null,
            };
          }
          if (table === 'monthly_deductions' && state.op === 'select') {
            return {
              data: [{ id: UUIDS.essA, employee_id: UUIDS.employee, region_id: UUIDS.regionA, status: currentStatus }],
              error: null,
            };
          }
          if (table === 'regions') {
            return { data: [{ id: UUIDS.regionA, work_days: [1, 2, 3, 4, 5, 6] }], error: null };
          }
          if (table === 'holidays' || table === 'attendances' || table === 'deduction_rules') {
            return { data: [], error: null };
          }
          if (table === 'monthly_deductions' && (state.op === 'upsert' || state.op === 'update')) {
            return { data: [{ id: UUIDS.essA, status: 'finalized' }], error: null };
          }
          return { data: [], error: null };
        },
      }),
    );

    // Finalized adjustment -> 409 Conflict
    const adjFinalized = await app.request(`/api/deductions/monthly/${UUIDS.essA}/adjust`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${branchJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ manual_adjustment: -10000, adjustment_note: 'Koreksi gangguan' }),
    });
    assert.equal(adjFinalized.status, 409);

    // Generate on finalized period -> 409 Conflict
    const genFinalized = await app.request('/api/deductions/generate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${branchJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ period_month: 11, period_year: 2026, region_id: UUIDS.regionA }),
    });
    assert.equal(genFinalized.status, 409);

    // Draft period -> generate & finalize succeed
    currentStatus = 'draft';
    const genDraft = await app.request('/api/deductions/generate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${branchJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ period_month: 11, period_year: 2026, region_id: UUIDS.regionA }),
    });
    assert.equal(genDraft.status, 200);

    const finalizeOk = await app.request('/api/deductions/finalize', {
      method: 'POST',
      headers: { Authorization: `Bearer ${superJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ period_month: 11, period_year: 2026, region_id: UUIDS.regionA }),
    });
    assert.equal(finalizeOk.status, 200);
  });

  it('Recruitment: 1-click convert applicant creates employee account and marks applicant converted', async () => {
    const branchJwt = await signTestJwt(UUIDS.branchAdmin);

    const app = createApp(
      TEST_ENV,
      createMockClients({
        onQuery: (table, state) => {
          if (table === 'users_profile' && state.op === 'select') {
            return { data: PROFILES[state.filters.id as string] ?? null, error: null };
          }
          if (table === 'applicants' && state.op === 'select') {
            return {
              data: {
                id: UUIDS.essA,
                region_id: UUIDS.regionA,
                full_name: 'Wahyu Pelamar',
                email: 'wahyu@example.com',
                phone: '081234567890',
                stage: 'accepted',
                converted_employee_id: null,
              },
              error: null,
            };
          }
          if (table === 'work_locations' && state.op === 'select') {
            return { data: { id: UUIDS.locA, region_id: UUIDS.regionA }, error: null };
          }
          if (table === 'users_profile' && state.op === 'insert') {
            return { data: { id: UUIDS.otherEmployee, employee_code: 'JKT888', full_name: 'Wahyu Pelamar' }, error: null };
          }
          if (table === 'applicants' && state.op === 'update') {
            return { data: { id: UUIDS.essA, stage: 'accepted', converted_employee_id: UUIDS.otherEmployee }, error: null };
          }
          return { data: null, error: null };
        },
      }),
    );

    const convertRes = await app.request(`/api/recruitment/applicants/${UUIDS.essA}/convert`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${branchJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        employee_code: 'jkt888',
        work_location_id: UUIDS.locA,
        position: 'Security Officer',
      }),
    });
    assert.equal(convertRes.status, 201);
    const json = (await convertRes.json()) as { data: { employee: { employee_code: string }; generated_password?: string } };
    assert.equal(json.data.employee.employee_code, 'JKT888');
    assert.ok(json.data.generated_password);
  });
});
