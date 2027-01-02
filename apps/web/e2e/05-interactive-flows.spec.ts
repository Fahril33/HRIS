import { expect, test, type Route } from '@playwright/test';
import type { LeaveRequestItem, Payslip } from '@hris/shared';
import { createValidCompensationXlsxBuffer } from './helpers';

const SATKER_ID = 'bc771738-fa97-4c8d-b945-cf708d84a071';
const EMP_ID = '6236421f-461d-47b0-a11b-72781705accb';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const POS_ID = '67cc7476-0edf-4640-b7e1-759dc81d685d';
const LEAVE_TYPE_ID = '77777777-7777-4777-8777-777777777777';

const site = {
  id: SATKER_ID,
  code: 'PLU',
  name: 'Palu Timur',
  address: 'Jl. Moh. Hatta No. 1, Palu',
  timezone: 'Asia/Makassar',
  latitude: -0.8904,
  longitude: 119.8791,
  radius_meters: 150,
  is_active: true,
  config: {
    require_selfie: true,
    allow_wfh: true,
    allow_early_clock_out: false,
    default_late_tolerance_minutes: 5,
    cutoff_day: 25,
    late_fine_tiers: [],
  },
};

const employeeItem = {
  id: EMP_ID,
  nik: '7271010101950001',
  employee_code: 'PLU-001',
  full_name: 'Budi Santoso',
  email: 'budi@company.test',
  phone: '081234567890',
  role: 'EMPLOYEE',
  account_status: 'ACTIVE',
  is_location_locked: true,
  is_shift_locked: false,
  satker: site,
  position: { id: POS_ID, code: 'SEC', name: 'Security' },
  default_shift: null,
};

const adminItem = {
  id: ADMIN_ID,
  nik: '7271010101900001',
  employee_code: 'SUP-001',
  full_name: 'Super Admin',
  email: 'superadmin@company.test',
  phone: null,
  role: 'SUPER_ADMIN',
  account_status: 'ACTIVE',
  is_location_locked: false,
  is_shift_locked: false,
  satker: null,
  position: null,
  default_shift: null,
};

function ok(route: Route, data: unknown, status = 200, meta?: Record<string, unknown>) {
  return route.fulfill({
    status,
    json: meta ? { success: true, message: 'OK', data, meta } : { success: true, message: 'OK', data },
  });
}

function fail(route: Route, status: number, errorCode: string, message: string) {
  return route.fulfill({
    status,
    json: { success: false, error_code: errorCode, message },
  });
}

test.describe('Wave 5 — Interactive Flows (Leaves, Compensations, Payslips, Popover & Auth Refresh)', () => {
  test('Employee /m/ess & /m/slip handle quota, create/edit/cancel leave, PDF letter, and published payslip', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 412, height: 915 });

    const leaveType = {
      id: LEAVE_TYPE_ID,
      code: 'ANNUAL',
      name: 'Cuti Tahunan',
      default_annual_quota: 12,
      is_paid: true,
      requires_superadmin: true,
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
    };
    const approvedLeave: LeaveRequestItem = {
      id: '88888888-8888-4888-8888-888888888881',
      request_number: 'LV-202612-0001',
      user_id: EMP_ID,
      employee_name: 'Budi Santoso',
      employee_code: 'PLU-001',
      satker_id: SATKER_ID,
      satker_name: 'Palu Timur',
      category: 'LEAVE',
      leave_type_id: LEAVE_TYPE_ID,
      leave_type_name: 'Cuti Tahunan',
      start_date: '2026-12-10',
      end_date: '2026-12-11',
      total_days: 2,
      reason: 'Acara keluarga di Makassar',
      attachment_url: null,
      status: 'APPROVED',
      hrd_reviewed_by: null,
      hrd_reviewed_at: '2026-12-09T08:00:00Z',
      hrd_note: 'Disetujui HRD',
      superadmin_reviewed_by: ADMIN_ID,
      superadmin_reviewed_at: '2026-12-09T09:00:00Z',
      superadmin_note: 'Disetujui Super Admin',
      letter_number: 'SC/2026/12/0001',
      created_at: '2026-12-08T08:00:00Z',
      updated_at: '2026-12-09T09:00:00Z',
    };
    const pendingLeaveId = '88888888-8888-4888-8888-888888888882';
    let requests: LeaveRequestItem[] = [approvedLeave];

    const now = new Date();
    const currentMonth = now.getMonth() + 1;
    const currentYear = now.getFullYear();
    const publishedSlip: Payslip = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      user_id: EMP_ID,
      employee_name: 'Budi Santoso',
      employee_code: 'PLU-001',
      position_name: 'Security',
      satker_id: SATKER_ID,
      satker_name: 'Palu Timur',
      period_year: currentYear,
      period_month: currentMonth,
      period_start_date: `${currentYear}-${String(currentMonth).padStart(2, '0')}-01`,
      period_end_date: `${currentYear}-${String(currentMonth).padStart(2, '0')}-28`,
      total_present_days: 21,
      total_late_count: 1,
      total_leave_days: 2,
      total_sick_days: 0,
      total_absent_days: 0,
      base_salary_idr: 3_500_000,
      allowance_idr: 500_000,
      late_deduction_idr: 15_000,
      absent_deduction_idr: 0,
      bpjs_kesehatan_employee_idr: 35_000,
      bpjs_tk_employee_idr: 70_000,
      other_deductions_idr: 50_000,
      net_salary_idr: 3_830_000,
      breakdown_detail: { manual_note: 'Potongan koperasi' },
      is_published: true,
      generated_at: '2026-12-18T02:00:00Z',
    };

    await page.route('**/api/v1/**', async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.slice('/api/v1'.length);
      const method = route.request().method();

      if (path === '/auth/refresh' && method === 'POST') {
        return ok(route, { expires_at: Math.floor(Date.now() / 1000) + 900 });
      }
      if (path === '/auth/me') return ok(route, employeeItem);
      if (path === '/healthz') return ok(route, { status: 'healthy' });
      if (path === '/leave-types') return ok(route, [leaveType]);
      if (path === '/leave-requests/quota') {
        return ok(route, [
          {
            leave_type_id: LEAVE_TYPE_ID,
            code: 'ANNUAL',
            name: 'Cuti Tahunan',
            annual_quota: 12,
            used_days: 2,
            pending_days: 0,
            remaining_days: 10,
          },
        ]);
      }
      if (path === '/leave-requests' && method === 'GET') {
        const statusParam = url.searchParams.get('status');
        const filtered = statusParam ? requests.filter((r) => r.status === statusParam) : requests;
        return ok(route, filtered, 200, { page: 1, limit: 50, total: filtered.length });
      }
      if (path === '/leave-requests' && method === 'POST') {
        const created: LeaveRequestItem = {
          ...approvedLeave,
          id: pendingLeaveId,
          request_number: 'LV-202612-0002',
          reason: 'Keperluan keluarga mendadak',
          status: 'PENDING_HRD',
          hrd_note: null,
          superadmin_note: null,
          letter_number: null,
        };
        requests = [created, ...requests];
        return ok(route, created, 201);
      }
      if (path === `/leave-requests/${pendingLeaveId}` && method === 'PUT') {
        requests = requests.map((r) =>
          r.id === pendingLeaveId ? { ...r, reason: 'Alasan cuti diperbarui lengkap' } : r,
        );
        return ok(route, requests.find((r) => r.id === pendingLeaveId));
      }
      if (path === `/leave-requests/${pendingLeaveId}/cancel` && method === 'POST') {
        requests = requests.map((r) =>
          r.id === pendingLeaveId ? { ...r, status: 'CANCELLED' } : r,
        );
        return ok(route, null);
      }
      if (path === `/leave-requests/${approvedLeave.id}/letter.pdf` && method === 'GET') {
        return route.fulfill({
          status: 200,
          headers: {
            'Content-Type': 'application/pdf',
            'Content-Disposition': 'attachment; filename="surat-cuti-SC-2026-12-0001.pdf"',
          },
          body: '%PDF-1.4\n%mock',
        });
      }
      if (path === '/payslips' && method === 'GET') {
        const qMonth = Number(url.searchParams.get('period_month'));
        const qYear = Number(url.searchParams.get('period_year'));
        const data = qMonth === currentMonth && qYear === currentYear ? [publishedSlip] : [];
        return ok(route, data, 200, { page: 1, limit: 5, total: data.length });
      }
      return ok(route, []);
    });

    // ESS flows (leave quota counts intentionally hidden from employee view)
    await page.goto('/m/ess');
    await expect(page.getByTestId('mobile-ess-header')).toBeVisible();
    await expect(page.getByText('Sisa 10 Hari')).toHaveCount(0);

    const [letterDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId(`mobile-ess-download-${approvedLeave.id}`).click(),
    ]);
    expect(letterDownload.suggestedFilename()).toContain('surat-cuti-SC-2026-12-0001.pdf');

    await page.getByTestId('mobile-ess-create-btn').click();
    await page.getByLabel('Alasan / Keterangan').fill('Keperluan keluarga mendadak');
    await page.getByTestId('mobile-ess-submit-btn').click();
    await expect(page.getByText('LV-202612-0002')).toBeVisible();

    await page.getByTestId(`mobile-ess-edit-${pendingLeaveId}`).click();
    await page.getByLabel('Alasan / Keterangan').fill('Alasan cuti diperbarui lengkap');
    await page.getByTestId('mobile-ess-submit-btn').click();
    await expect(page.getByText('Alasan cuti diperbarui lengkap')).toBeVisible();

    await page.getByTestId(`mobile-ess-cancel-${pendingLeaveId}`).click();
    await page.getByTestId('mobile-ess-confirm-cancel-btn').click();
    await expect(page.getByText('Pengajuan dibatalkan', { exact: true })).toBeVisible();

    // Slip Gaji flows
    await page.goto('/m/slip');
    await expect(page.getByTestId('mobile-slip-net-salary')).toContainText('Rp 3.830.000');
    await expect(page.getByText('Potongan koperasi')).toBeVisible();
    await page.getByTestId('mobile-slip-prev').click();
    await expect(page.getByText('Slip Gaji Belum Terbit')).toBeVisible();
  });

  test('Super Admin /admin/ess, /admin/potongan & /admin/kasbon-slip handle review, revoke, compensation upsert/import, and payslip publish', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    let leaveTypes = [
      {
        id: LEAVE_TYPE_ID,
        code: 'ANNUAL',
        name: 'Cuti Tahunan',
        default_annual_quota: 12,
        is_paid: true,
        requires_superadmin: true,
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
      },
    ];
    let requests: LeaveRequestItem[] = [
      {
        id: '99999999-9999-4999-8999-999999999991',
        request_number: 'LV-202612-0005',
        user_id: EMP_ID,
        employee_name: 'Budi Santoso',
        employee_code: 'PLU-001',
        satker_id: SATKER_ID,
        satker_name: 'Palu Timur',
        category: 'LEAVE',
        leave_type_id: LEAVE_TYPE_ID,
        leave_type_name: 'Cuti Tahunan',
        start_date: '2026-12-20',
        end_date: '2026-12-21',
        total_days: 2,
        reason: 'Pernikahan saudara kandung',
        attachment_url: null,
        status: 'PENDING_SUPERADMIN',
        hrd_reviewed_by: null,
        hrd_reviewed_at: '2026-12-12T08:00:00Z',
        hrd_note: 'Disetujui tahap HRD',
        superadmin_reviewed_by: null,
        superadmin_reviewed_at: null,
        superadmin_note: null,
        letter_number: null,
        created_at: '2026-12-11T08:00:00Z',
        updated_at: '2026-12-12T08:00:00Z',
      },
    ];
    let compensationSaved = false;
    const slipId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
    let payslips: Payslip[] = [];

    await page.route('**/api/v1/**', async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.slice('/api/v1'.length);
      const method = route.request().method();

      if (path === '/auth/refresh' && method === 'POST') {
        return ok(route, { expires_at: Math.floor(Date.now() / 1000) + 900 });
      }
      if (path === '/auth/me') return ok(route, adminItem);
      if (path === '/healthz') return ok(route, { status: 'healthy' });
      if (path === '/satkers') return ok(route, [site], 200, { page: 1, limit: 100, total: 1 });
      if (path === '/employees') {
        return ok(route, [employeeItem], 200, { page: 1, limit: 20, total: 1 });
      }
      if (path === `/employees/${EMP_ID}/compensation` && method === 'GET') {
        if (!compensationSaved) {
          return fail(route, 404, 'NOT_FOUND', 'Kompensasi belum diatur.');
        }
        return ok(route, {
          user_id: EMP_ID,
          base_salary_idr: 3_500_000,
          fixed_allowance_idr: 500_000,
          bpjs_kesehatan_employee_idr: 35_000,
          bpjs_kesehatan_company_idr: 140_000,
          bpjs_tk_employee_idr: 70_000,
          bpjs_tk_company_idr: 150_000,
          effective_from: '2026-12-01',
          updated_at: '2026-12-18T02:00:00Z',
        });
      }
      if (path === `/employees/${EMP_ID}/compensation` && method === 'PUT') {
        compensationSaved = true;
        return ok(route, {
          user_id: EMP_ID,
          base_salary_idr: 3_500_000,
          fixed_allowance_idr: 500_000,
          bpjs_kesehatan_employee_idr: 35_000,
          bpjs_kesehatan_company_idr: 140_000,
          bpjs_tk_employee_idr: 70_000,
          bpjs_tk_company_idr: 150_000,
          effective_from: '2026-12-01',
          updated_at: '2026-12-18T02:00:00Z',
        });
      }
      if (path === '/compensations/import' && method === 'POST') {
        return ok(route, {
          total_rows: 2,
          success_count: 1,
          failed_count: 1,
          errors: [{ row: 3, identifier: '999999', message: 'Karyawan tidak ditemukan.' }],
        });
      }
      if (path === '/leave-requests' && method === 'GET') {
        const statusParam = url.searchParams.get('status');
        const filtered = statusParam ? requests.filter((r) => r.status === statusParam) : requests;
        return ok(route, filtered, 200, { page: 1, limit: 20, total: filtered.length });
      }
      if (path === `/leave-requests/${requests[0]!.id}/review` && method === 'POST') {
        requests = requests.map((r) =>
          r.id === requests[0]!.id
            ? { ...r, status: 'APPROVED', letter_number: 'SC/2026/12/0009' }
            : r,
        );
        return ok(route, requests[0]);
      }
      if (path === `/leave-requests/${requests[0]!.id}/revoke` && method === 'POST') {
        requests = requests.map((r) =>
          r.id === requests[0]!.id ? { ...r, status: 'CANCELLED', letter_number: null } : r,
        );
        return ok(route, requests[0]);
      }
      if (path === '/leave-types' && method === 'GET') return ok(route, leaveTypes);
      if (path === '/leave-types' && method === 'POST') {
        const created = {
          id: '77777777-7777-4777-8777-777777777779',
          code: 'MARRIAGE',
          name: 'Cuti Menikah',
          default_annual_quota: 3,
          is_paid: true,
          requires_superadmin: true,
          is_active: true,
          created_at: '2026-12-18T00:00:00Z',
        };
        leaveTypes = [...leaveTypes, created];
        return ok(route, created, 201);
      }
      if (path === '/payslips' && method === 'GET') {
        return ok(route, payslips, 200, { page: 1, limit: 20, total: payslips.length });
      }
      if (path === '/payslips/generate' && method === 'POST') {
        payslips = [
          {
            id: slipId,
            user_id: EMP_ID,
            employee_name: 'Budi Santoso',
            employee_code: 'PLU-001',
            position_name: 'Security',
            satker_id: SATKER_ID,
            satker_name: 'Palu Timur',
            period_year: 2026,
            period_month: 12,
            period_start_date: '2026-12-01',
            period_end_date: '2026-12-31',
            total_present_days: 22,
            total_late_count: 0,
            total_leave_days: 0,
            total_sick_days: 0,
            total_absent_days: 0,
            base_salary_idr: 3_500_000,
            allowance_idr: 500_000,
            late_deduction_idr: 0,
            absent_deduction_idr: 0,
            bpjs_kesehatan_employee_idr: 35_000,
            bpjs_tk_employee_idr: 70_000,
            other_deductions_idr: 0,
            net_salary_idr: 3_895_000,
            breakdown_detail: {},
            is_published: false,
            generated_at: '2026-12-18T02:00:00Z',
          },
        ];
        return ok(route, {
          generated_count: 1,
          skipped_published_count: 0,
          missing_compensation_count: 0,
          missing_compensation_user_ids: [],
        });
      }
      if (path === `/payslips/${slipId}` && method === 'PATCH') {
        payslips = payslips.map((s) =>
          s.id === slipId
            ? {
                ...s,
                other_deductions_idr: 95_000,
                net_salary_idr: 3_800_000,
                breakdown_detail: { manual_note: 'Cicilan seragam' },
              }
            : s,
        );
        return ok(route, payslips[0]);
      }
      if (path === '/payslips/publish' && method === 'POST') {
        payslips = payslips.map((s) => ({ ...s, is_published: true }));
        return ok(route, { published_count: 1 });
      }
      return ok(route, []);
    });

    // 1. ESS Review, Revoke validation & Leave Type Create
    await page.goto('/admin/ess');
    await expect(page.getByText('LV-202612-0005')).toBeVisible();
    await page.getByTestId(`admin-ess-approve-${requests[0]!.id}`).click();
    await page.getByTestId('modal-ess-review-submit-btn').click();
    await expect(page.getByText('Pengajuan disetujui', { exact: true })).toBeVisible();

    await page.getByTestId('admin-ess-status-approved').click();
    await page.getByTestId(`admin-ess-revoke-${requests[0]!.id}`).click();
    const revokeInput = page.getByLabel('Alasan Pencabutan (Wajib min. 5 karakter)');
    await revokeInput.fill('abc');
    await page.getByTestId('modal-ess-revoke-submit-btn').click();
    await expect(page.getByText('Alasan pembatalan persetujuan minimal 5 karakter')).toBeVisible();
    await revokeInput.fill('Jadwal penugasan berubah mendadak.');
    await page.getByTestId('modal-ess-revoke-submit-btn').click();
    await expect(page.getByText('Persetujuan dicabut', { exact: true })).toBeVisible();

    await page.getByTestId('admin-ess-tab-types').click();
    await page.getByTestId('admin-ess-create-leave-type-btn').click();
    await page.getByLabel('Kode Jenis Cuti').fill('MARRIAGE');
    await page.getByLabel('Kuota Tahunan (Hari)').fill('3');
    await page.getByLabel('Nama Jenis Cuti').fill('Cuti Menikah');
    await page.getByTestId('modal-leave-type-submit-btn').click();
    await expect(page.getByText('Cuti Menikah')).toBeVisible();

    // 2. Compensation Upsert (after 404) & Excel Import error report
    await page.goto('/admin/potongan');
    await page.getByTestId(`admin-comp-edit-${EMP_ID}`).click();
    await expect(page.getByText(/Kompensasi belum pernah diatur/)).toBeVisible();
    await page.getByLabel('Gaji Pokok (IDR)').fill('3500000');
    await page.getByLabel('Tunjangan Tetap (IDR)').fill('500000');
    await page.getByTestId('modal-comp-submit-btn').click();
    await expect(page.getByText('Kompensasi disimpan', { exact: true })).toBeVisible();

    await page.getByTestId('admin-comp-tab-import').click();
    await page.getByTestId('admin-comp-import-input').setInputFiles({
      name: 'kompensasi.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: await createValidCompensationXlsxBuffer(),
    });
    await page.getByTestId('admin-comp-import-submit-btn').click();
    await page.getByTestId('modal-comp-import-confirm-btn').click();
    await expect(page.getByText('Karyawan tidak ditemukan.')).toBeVisible();

    // 3. Payslips Generate, Edit Draft, and Publish (immutable)
    await page.goto('/admin/kasbon-slip');
    await page.getByTestId('admin-payslip-generate-btn').click();
    await page.getByRole('button', { name: 'Ya, Generate Draft' }).click();
    await expect(page.getByText('Rp 3.895.000')).toBeVisible();

    await page.getByTestId(`admin-payslip-edit-${slipId}`).click();
    await page.getByLabel('Potongan Lainnya / Manual (IDR)').fill('95000');
    await page.getByLabel('Catatan Penyesuaian (Opsional)').fill('Cicilan seragam');
    await page.getByTestId('modal-payslip-edit-submit-btn').click();
    await expect(page.getByText('Rp 3.800.000', { exact: true })).toBeVisible();

    await page.getByTestId(`admin-payslip-publish-${slipId}`).click();
    await page.getByTestId('modal-payslip-publish-confirm-btn').click();
    await expect(page.getByText('Slip gaji diterbitkan', { exact: true })).toBeVisible();
    await expect(page.getByTestId(`admin-payslip-edit-${slipId}`)).toHaveCount(0);
  });

  test('Minimized sidebar popover stays wide and AuthContext recovers on 401 refresh then redirects on failure', async ({
    page,
  }) => {
    let satkerCalls = 0;
    let shouldFailRefresh = false;

    await page.route('**/api/v1/**', async (route) => {
      const path = new URL(route.request().url()).pathname.slice('/api/v1'.length);
      const method = route.request().method();

      if (path === '/auth/refresh' && method === 'POST') {
        if (shouldFailRefresh) {
          return fail(route, 401, 'UNAUTHORIZED', 'Refresh token tidak valid');
        }
        return ok(route, { expires_at: Math.floor(Date.now() / 1000) + 900 });
      }
      if (path === '/auth/me') {
        if (shouldFailRefresh) {
          return fail(route, 401, 'UNAUTHORIZED', 'Sesi kedaluwarsa');
        }
        return ok(route, adminItem);
      }
      if (path === '/healthz') return ok(route, { status: 'healthy' });
      if (path === '/satkers' && method === 'GET') {
        satkerCalls += 1;
        if (satkerCalls === 1 || shouldFailRefresh) {
          return fail(route, 401, 'UNAUTHORIZED', 'Token kedaluwarsa');
        }
        return ok(route, [site], 200, { page: 1, limit: 100, total: 1 });
      }
      return ok(route, [], 200, { page: 1, limit: 20, total: 0 });
    });

    await page.goto('/admin/dashboard');
    await expect(page).toHaveURL(/\/admin\/dashboard/);
    await expect.poll(() => satkerCalls).toBeGreaterThanOrEqual(2);

    // Collapsed sidebar profile popover must be >= 200px wide (not shrunken to 56px)
    await page.getByRole('button', { name: 'Perkecil sidebar' }).click();
    await page.getByTestId('shell-admin-user-menu-btn').click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    const box = await menu.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(200);

    // Force refresh failure -> session cleared & redirected to /login
    shouldFailRefresh = true;
    await page.reload();
    await expect(page).toHaveURL(/\/login/);
  });
});
