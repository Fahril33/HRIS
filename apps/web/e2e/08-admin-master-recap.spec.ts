import { expect, test, type Page, type Route } from '@playwright/test';
import { createValidEmployeeXlsxBuffer } from './helpers';

const SATKER_ID = 'bc771738-fa97-4c8d-b945-cf708d84a071';
const POS_ID = '67cc7476-0edf-4640-b7e1-759dc81d685d';
const SHIFT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const EMP_ID = '6236421f-461d-47b0-a11b-72781705accb';
const PENDING_ID = '6236421f-461d-47b0-a11b-72781705acc9';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';

const baseSatker = {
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

const basePosition = {
  id: POS_ID,
  code: 'SEC',
  name: 'Security',
  description: 'Petugas keamanan',
  is_active: true,
};

const baseShift = {
  id: SHIFT_ID,
  satker_id: SATKER_ID,
  code: 'PAGI',
  name: 'Shift Pagi',
  start_time: '08:00:00',
  end_time: '17:00:00',
  is_overnight: false,
  late_tolerance_minutes: 5,
  is_active: true,
  satker: baseSatker,
};

const superAdmin = {
  id: ADMIN_ID,
  nik: '7271010101900001',
  employee_code: 'SUP-001',
  full_name: 'Super Admin',
  email: 'superadmin@company.test',
  phone: null,
  role: 'SUPER_ADMIN',
  account_status: 'ACTIVE',
  satker: null,
  position: null,
  default_shift: null,
};

const activeEmployee = {
  id: EMP_ID,
  nik: '7271010101950001',
  employee_code: 'PLU-001',
  full_name: 'Budi Santoso',
  email: 'budi@company.test',
  phone: '081234567890',
  role: 'EMPLOYEE',
  account_status: 'ACTIVE',
  satker: baseSatker,
  position: basePosition,
  default_shift: baseShift,
};

const pendingEmployee = {
  id: PENDING_ID,
  nik: '7271010101990002',
  employee_code: null,
  full_name: 'Rina Pendaftar',
  email: 'rina@company.test',
  phone: '081299988877',
  role: 'EMPLOYEE',
  account_status: 'PENDING',
  satker: baseSatker,
  position: basePosition,
  created_at: '2026-12-18T02:00:00Z',
};

function ok(route: Route, data: unknown, status = 200, meta?: Record<string, unknown>) {
  return route.fulfill({
    status,
    json: meta ? { success: true, message: 'OK', data, meta } : { success: true, message: 'OK', data },
  });
}

type Handler = (route: Route, path: string, method: string, url: URL) => Promise<unknown> | undefined;

async function mockAdminApi(page: Page, handler: Handler) {
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice('/api/v1'.length);
    const method = route.request().method();

    if (path === '/auth/refresh' && method === 'POST') {
      return ok(route, { expires_at: Math.floor(Date.now() / 1000) + 900 });
    }
    if (path === '/auth/me') return ok(route, superAdmin);
    if (path === '/healthz') return ok(route, { status: 'healthy' });
    if (path === '/leave-requests' && method === 'GET') {
      return ok(route, [], 200, { page: 1, limit: 1, total: 0 });
    }

    const handled = handler(route, path, method, url);
    if (handled) return handled;
    return ok(route, [], 200, { page: 1, limit: 20, total: 0 });
  });
}

test.describe('Wave 8 — Admin Master, Attendance Recap & Payslip Export', () => {
  test('Karyawan (/admin/karyawan): create employee, bulk import .xlsx, create shift, and verify pending applicant', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const employees = [activeEmployee];
    const shifts = [baseShift];
    let pending = [pendingEmployee];
    let importCalled = false;
    let verifyPayload: Record<string, unknown> | null = null;

    await mockAdminApi(page, (route, path, method, url) => {
      if (path === '/satkers' && method === 'GET') {
        return ok(route, [baseSatker], 200, { page: 1, limit: 200, total: 1 });
      }
      if (path === '/positions' && method === 'GET') {
        return ok(route, [basePosition], 200, { page: 1, limit: 200, total: 1 });
      }
      if (path === '/shifts' && method === 'GET') {
        return ok(route, shifts, 200, { page: 1, limit: 200, total: shifts.length });
      }
      if (path === '/shifts' && method === 'POST') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        const created = {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
          satker_id: String(body.satker_id ?? SATKER_ID),
          code: String(body.code ?? 'SIANG'),
          name: String(body.name ?? 'Shift Siang'),
          start_time: String(body.start_time ?? '13:00:00'),
          end_time: String(body.end_time ?? '21:00:00'),
          is_overnight: Boolean(body.is_overnight),
          late_tolerance_minutes: Number(body.late_tolerance_minutes ?? 5),
          is_active: true,
          satker: baseSatker,
        };
        shifts.push(created);
        return ok(route, created, 201);
      }
      if (path === '/settings/registration' && method === 'GET') {
        return ok(route, { is_open: true, ends_at: null });
      }
      if (path === '/employees' && method === 'GET') {
        const status = url.searchParams.get('account_status');
        if (status === 'PENDING_APPROVAL') {
          return ok(route, pending, 200, { page: 1, limit: 50, total: pending.length });
        }
        return ok(route, employees, 200, { page: 1, limit: 20, total: employees.length });
      }
      if (path === '/employees' && method === 'POST') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        const created = {
          ...activeEmployee,
          id: '6236421f-461d-47b0-a11b-72781705acc3',
          nik: String(body.nik ?? ''),
          full_name: String(body.full_name ?? ''),
          email: String(body.email ?? ''),
        };
        employees.unshift(created);
        return ok(route, created, 201);
      }
      if (path === '/employees/import' && method === 'POST') {
        importCalled = true;
        return ok(route, {
          total_rows: 2,
          success_count: 1,
          failed_count: 1,
          errors: [{ row: 3, email: 'duplikat@company.test', message: 'Email sudah terdaftar' }],
        });
      }
      if (path === `/employees/${EMP_ID}/schedules` && method === 'GET') {
        return ok(route, {
          employee_id: EMP_ID,
          default_shift: baseShift,
          weekly_schedules: [],
          date_overrides: [],
        });
      }
      if (path === `/employees/${PENDING_ID}/verify` && method === 'PATCH') {
        verifyPayload = route.request().postDataJSON() as Record<string, unknown>;
        pending = [];
        return ok(route, { ...pendingEmployee, account_status: 'ACTIVE' });
      }
      return undefined;
    });

    await page.goto('/admin/karyawan');
    await expect(page.getByText('Budi Santoso', { exact: true })).toBeVisible();

    // 1. Create employee modal
    await page.getByRole('button', { name: 'Tambah Karyawan' }).click();
    const empDialog = page.getByRole('dialog', { name: 'Tambah Karyawan Baru' });
    await expect(empDialog).toBeVisible();
    await empDialog.getByPlaceholder('Contoh: Budi Santoso').fill('Dewi Lestari');
    await empDialog.getByPlaceholder('nama@perusahaan.id').fill('dewi.lestari@company.test');
    await empDialog.getByPlaceholder('Minimal 8 karakter').fill('Password123!');
    await empDialog.getByTestId('modal-employee-save-btn').click();
    await expect(page.getByText('Karyawan berhasil didaftarkan')).toBeVisible();
    await expect(page.getByText('Dewi Lestari', { exact: true })).toBeVisible();

    // 2. Bulk import .xlsx modal
    await page.getByTestId('admin-employees-import-btn').click();
    const importDialog = page.getByRole('dialog', { name: 'Import Massal Karyawan (.xlsx)' });
    await expect(importDialog).toBeVisible();
    await importDialog.getByTestId('employee-import-file-input').setInputFiles({
      name: 'karyawan.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: await createValidEmployeeXlsxBuffer(),
    });
    await importDialog.getByTestId('employee-import-submit-btn').click();
    await expect(importDialog.getByTestId('employee-import-result')).toBeVisible();
    await expect(importDialog.getByText('Total: 2 baris')).toBeVisible();
    expect(importCalled).toBe(true);
    await importDialog.getByRole('button', { name: 'Tutup', exact: true }).click();

    // 3. Shifts tab -> create shift
    await page.getByTestId('admin-employees-tab-shifts').click();
    await page.getByRole('button', { name: 'Tambah Shift' }).click();
    const shiftDialog = page.getByRole('dialog', { name: 'Tambah Master Shift' });
    await expect(shiftDialog).toBeVisible();
    await shiftDialog.getByPlaceholder('Contoh: PAGI', { exact: true }).fill('SIANG');
    await shiftDialog.getByPlaceholder('Contoh: Shift Pagi', { exact: true }).fill('Shift Siang');
    await shiftDialog.getByRole('button', { name: 'Simpan Shift' }).click();
    await expect(page.getByText('Shift Siang', { exact: true }).first()).toBeVisible();

    // 4. Verification tab -> approve pending applicant
    await page.getByTestId('admin-employees-tab-verification').click();
    await expect(page.getByText('Rina Pendaftar')).toBeVisible();
    await page.getByRole('button', { name: 'Setujui' }).click();
    const verifyDialog = page.getByRole('dialog', { name: 'Setujui Pendaftar?' });
    await expect(verifyDialog).toBeVisible();
    await verifyDialog.getByRole('button', { name: 'Ya, Setujui' }).click();
    expect(verifyPayload).toMatchObject({
      action: 'APPROVE',
      is_location_locked: true,
      is_shift_locked: true,
    });
    expect(
      String((verifyPayload as Record<string, unknown> | null)?.join_date ?? ''),
    ).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await expect(page.getByText('Tidak ada pendaftar yang menunggu verifikasi')).toBeVisible();
  });

  test('Wilayah (/admin/wilayah): create Satker, create Holiday, and create Position', async ({ page }) => {
    test.setTimeout(60_000);
    const satkers = [baseSatker];
    const holidays: Array<Record<string, unknown>> = [];
    const positions = [basePosition];
    let createdSatkerConfig: Record<string, unknown> | null = null;

    await mockAdminApi(page, (route, path, method) => {
      if (path === '/satkers' && method === 'GET') {
        return ok(route, satkers, 200, { page: 1, limit: 200, total: satkers.length });
      }
      if (path === '/satkers' && method === 'POST') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        createdSatkerConfig = (body.config as Record<string, unknown> | undefined) ?? null;
        const created = {
          ...baseSatker,
          id: 'bc771738-fa97-4c8d-b945-cf708d84a072',
          code: String(body.code ?? 'MKS'),
          name: String(body.name ?? 'Makassar'),
          config: (body.config as typeof baseSatker.config) ?? baseSatker.config,
        };
        satkers.push(created);
        return ok(route, created, 201);
      }
      if (path === '/holidays' && method === 'GET') {
        return ok(route, holidays);
      }
      if (path === '/holidays' && method === 'POST') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        const created = {
          id: 'hhhhhhhh-hhhh-4hhh-8hhh-hhhhhhhhhhh1',
          satker_id: body.satker_id || null,
          holiday_date: String(body.holiday_date),
          name: String(body.name),
        };
        holidays.push(created);
        return ok(route, created, 201);
      }
      if (path === '/positions' && method === 'GET') {
        return ok(route, positions);
      }
      if (path === '/positions' && method === 'POST') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        const created = {
          id: '67cc7476-0edf-4640-b7e1-759dc81d685e',
          code: String(body.code),
          name: String(body.name),
          description: String(body.description ?? ''),
          is_active: true,
        };
        positions.push(created);
        return ok(route, created, 201);
      }
      return undefined;
    });

    await page.goto('/admin/wilayah');
    await expect(page.locator('main').getByText('Palu Timur').first()).toBeVisible();

    // 1. Create Satker (including Wave 6A allow_business_trip toggle)
    await page.getByRole('button', { name: 'Tambah Satker' }).click();
    await page.getByPlaceholder('STK-PLW-01').fill('MKS-01');
    await page.getByPlaceholder('Kantor Pelayanan Palu').fill('Kantor Makassar');
    await page.getByPlaceholder('Jl. Moh. Yamin No. 12, Palu').fill('Jl. Sudirman No. 10, Makassar');
    const bizTripCheckbox = page.getByTestId('admin-wilayah-allow-business-trip-checkbox');
    await expect(bizTripCheckbox).toBeChecked();
    await bizTripCheckbox.uncheck();
    await page.getByRole('button', { name: 'Buat Satker' }).click();
    await expect(page.locator('main').getByText('Kantor Makassar').first()).toBeVisible();
    expect(createdSatkerConfig).toMatchObject({ allow_business_trip: false });

    // 2. Holidays tab -> create holiday
    await page.getByTestId('admin-wilayah-tab-holidays').click();
    await page.getByRole('button', { name: 'Tambah Hari Libur' }).click();
    const holidayDialog = page.getByRole('dialog', { name: 'Tambah Hari Libur' });
    await expect(holidayDialog).toBeVisible();
    await holidayDialog.locator('input[type="date"]').fill('2026-12-25');
    await holidayDialog.getByPlaceholder('Hari Raya Idul Fitri').fill('Hari Natal');
    await holidayDialog.getByRole('button', { name: 'Simpan' }).click();
    await expect(page.getByText('Hari Natal').first()).toBeVisible();

    // 3. Positions tab -> create position
    await page.getByTestId('admin-wilayah-tab-positions').click();
    await page.getByRole('button', { name: 'Tambah Jabatan' }).click();
    const posDialog = page.getByRole('dialog', { name: 'Tambah Jabatan Baru' });
    await expect(posDialog).toBeVisible();
    await posDialog.getByPlaceholder('SEC', { exact: true }).fill('DRV');
    await posDialog.getByPlaceholder('Security', { exact: true }).fill('Driver');
    await posDialog.getByRole('button', { name: 'Simpan' }).click();
    await expect(page.getByText('Driver', { exact: true })).toBeVisible();
  });

  test('Rekap & Slip (/admin/rekap, /admin/kasbon-slip): submit correction, export recap, and export payslip Excel', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    let correctionPayload: Record<string, unknown> | null = null;
    let payslipsFetchedForExport = false;
    let needsReviewQueryParamSeen = false;

    const attendanceRow = {
      id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
      user_id: EMP_ID,
      attendance_date: new Date().toISOString().slice(0, 10),
      clock_in_at: `${new Date().toISOString().slice(0, 10)}T00:05:00Z`,
      clock_out_at: `${new Date().toISOString().slice(0, 10)}T09:05:00Z`,
      status: 'PRESENT',
      late_minutes: 0,
      fine_amount_idr: 0,
      is_outside_radius: false,
      work_mode: 'BUSINESS_TRIP',
      needs_review: true,
      risk_flags: ['BUSINESS_TRIP', 'IMPOSSIBLE_TRAVEL'],
      employee: activeEmployee,
      shift: baseShift,
      work_location: { id: SATKER_ID, name: baseSatker.name },
    };

    await mockAdminApi(page, (route, path, method, url) => {
      if (path === '/satkers' && method === 'GET') {
        return ok(route, [baseSatker], 200, { page: 1, limit: 200, total: 1 });
      }
      if (path === '/employees' && method === 'GET') {
        return ok(route, [activeEmployee], 200, { page: 1, limit: 200, total: 1 });
      }
      if (path === '/attendances' && method === 'GET') {
        if (url.searchParams.get('needs_review') === 'true') {
          needsReviewQueryParamSeen = true;
        }
        return ok(route, [attendanceRow], 200, { page: 1, limit: 20, total: 1 });
      }
      if (path === '/attendances/corrections' && method === 'POST') {
        correctionPayload = route.request().postDataJSON() as Record<string, unknown>;
        return ok(route, { ...attendanceRow, notes: String(correctionPayload.notes ?? '') }, 201);
      }
      if (path === '/payslips' && method === 'GET') {
        payslipsFetchedForExport = true;
        return ok(
          route,
          [
            {
              id: '55555555-5555-4555-8555-555555555555',
              user_id: EMP_ID,
              employee_name: 'Budi Santoso',
              employee_code: 'EMP-001',
              position_name: 'Security',
              satker_id: SATKER_ID,
              satker_name: 'Kantor Palu',
              period_year: 2026,
              period_month: 12,
              period_start_date: '2026-12-01',
              period_end_date: '2026-12-31',
              total_present_days: 22,
              total_late_count: 1,
              total_leave_days: 0,
              total_sick_days: 0,
              total_absent_days: 0,
              base_salary_idr: 4000000,
              allowance_idr: 500000,
              late_deduction_idr: 25000,
              absent_deduction_idr: 0,
              bpjs_kesehatan_employee_idr: 40000,
              bpjs_tk_employee_idr: 80000,
              other_deductions_idr: 0,
              net_salary_idr: 4355000,
              is_published: false,
            },
          ],
          200,
          { page: 1, limit: 20, total: 1 },
        );
      }
      return undefined;
    });

    // 1. Verify Wave 6A HRD review & risk_flags badges + ?needs_review=true filter, then submit manual attendance correction
    await page.goto('/admin/rekap');
    await expect(page.getByText('Budi Santoso', { exact: true })).toBeVisible();
    await expect(page.getByText('Perlu Tinjauan', { exact: true })).toBeVisible();
    await expect(page.getByText('Impossible Travel', { exact: true })).toBeVisible();
    await page.getByTestId('admin-recap-review-filter').selectOption('needs_review');
    await expect.poll(() => needsReviewQueryParamSeen).toBe(true);
    await page.getByTestId('admin-recap-correction-btn').click();
    const corrPanel = page.getByTestId('inline-attendance-correction-panel');
    await expect(corrPanel).toBeVisible();
    await corrPanel.getByRole('option').filter({ hasText: 'Budi Santoso' }).click();
    await corrPanel.locator('textarea').fill('Koreksi lupa absen pulang');
    await corrPanel.getByTestId('inline-correction-submit-btn').click();
    await expect(page.getByText('Koreksi absensi disimpan')).toBeVisible();
    expect(correctionPayload).toMatchObject({
      user_id: EMP_ID,
      correction_reason: 'Koreksi lupa absen pulang',
    });

    // 2. Monthly recap Excel export download
    await page.getByTestId('admin-recap-tab-monthly').click();
    const [recapDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('admin-recap-export-excel-btn').click(),
    ]);
    expect(recapDownload.suggestedFilename()).toMatch(/\.xlsx$/i);

    // 3. Admin payslip Excel export download (client-side XLSX supporting Draft & Published)
    await page.goto('/admin/kasbon-slip');
    const [payslipDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('admin-payslip-export-btn').click(),
    ]);
    const now = new Date();
    const expectedFilename = `rekap-gaji-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}.xlsx`;
    expect(payslipDownload.suggestedFilename()).toBe(expectedFilename);
    expect(payslipsFetchedForExport).toBe(true);
  });
});
