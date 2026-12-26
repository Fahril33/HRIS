import { expect, test, type Page, type Route } from '@playwright/test';
import type { Payslip } from '@hris/shared';

const SATKER_ID = 'bc771738-fa97-4c8d-b945-cf708d84a071';
const EMP_ID = '6236421f-461d-47b0-a11b-72781705accb';
const EMP2_ID = '6236421f-461d-47b0-a11b-72781705acc2';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const HRD_ID = '22222222-2222-4222-8222-222222222222';
const POS_ID = '67cc7476-0edf-4640-b7e1-759dc81d685d';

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
  config: { require_selfie: true, allow_wfh: true, late_fine_tiers: [] },
};

const position = { id: POS_ID, code: 'SEC', name: 'Security' };

const employee = {
  id: EMP_ID,
  nik: '7271010101950001',
  employee_code: 'PLU-001',
  full_name: 'Budi Santoso',
  email: 'budi@company.test',
  phone: '081234567890',
  role: 'EMPLOYEE',
  account_status: 'ACTIVE',
  satker: site,
  position,
  default_shift: null,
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

const hrd = {
  id: HRD_ID,
  nik: '7271010101910001',
  employee_code: 'HRD-001',
  full_name: 'Hana HRD',
  email: 'hrd@company.test',
  phone: null,
  role: 'HRD',
  account_status: 'ACTIVE',
  satker: site,
  position: null,
  default_shift: null,
};

const compensation = {
  user_id: EMP_ID,
  base_salary_idr: 4_200_000,
  fixed_allowance_idr: 600_000,
  bpjs_kesehatan_employee_idr: 42_000,
  bpjs_kesehatan_company_idr: 168_000,
  bpjs_tk_employee_idr: 84_000,
  bpjs_tk_company_idr: 180_000,
  effective_from: '2026-12-01',
  updated_at: '2026-12-10T02:00:00Z',
};

function slip(overrides: Partial<Payslip>): Payslip {
  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  const mm = String(month).padStart(2, '0');
  return {
    id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
    user_id: EMP_ID,
    employee_name: 'Budi Santoso',
    employee_code: 'PLU-001',
    position_name: 'Security',
    satker_id: SATKER_ID,
    satker_name: 'Palu Timur',
    period_year: year,
    period_month: month,
    period_start_date: `${year}-${mm}-01`,
    period_end_date: `${year}-${mm}-28`,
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
    ...overrides,
  };
}

function ok(route: Route, data: unknown, status = 200, meta?: Record<string, unknown>) {
  return route.fulfill({
    status,
    json: meta ? { success: true, message: 'OK', data, meta } : { success: true, message: 'OK', data },
  });
}

function fail(route: Route, status: number, errorCode: string, message: string) {
  return route.fulfill({ status, json: { success: false, error_code: errorCode, message } });
}

type Handler = (route: Route, path: string, method: string, url: URL) => Promise<unknown> | undefined;

async function mockApi(page: Page, me: unknown, handler: Handler) {
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice('/api/v1'.length);
    const method = route.request().method();

    if (path === '/auth/refresh' && method === 'POST') {
      return ok(route, { expires_at: Math.floor(Date.now() / 1000) + 900 });
    }
    if (path === '/auth/me') return ok(route, me);
    if (path === '/healthz') return ok(route, { status: 'healthy' });
    if (path === '/satkers') return ok(route, [site], 200, { page: 1, limit: 100, total: 1 });

    const handled = handler(route, path, method, url);
    if (handled) return handled;
    return ok(route, [], 200, { page: 1, limit: 20, total: 0 });
  });
}

test.describe('Wave 6 — HR & Payroll Complete Coverage', () => {
  test('Kompensasi: prefill existing data, 422 server error, template download, and import file validation', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    let putAttempt = 0;

    await mockApi(page, superAdmin, (route, path, method) => {
      if (path === '/employees' && method === 'GET') {
        return ok(route, [employee], 200, { page: 1, limit: 20, total: 1 });
      }
      if (path === `/employees/${EMP_ID}/compensation` && method === 'GET') {
        return ok(route, compensation);
      }
      if (path === `/employees/${EMP_ID}/compensation` && method === 'PUT') {
        putAttempt += 1;
        if (putAttempt === 1) {
          return fail(route, 422, 'VALIDATION_ERROR', 'Tanggal berlaku tidak valid.');
        }
        return ok(route, { ...compensation, base_salary_idr: 4_500_000 });
      }
      return undefined;
    });

    await page.goto('/admin/potongan');
    await expect(page.getByText('Budi Santoso', { exact: true })).toBeVisible();

    // Existing compensation is prefilled (200 path, not 404)
    await page.getByTestId(`admin-comp-edit-${EMP_ID}`).click();
    await expect(page.getByLabel('Gaji Pokok (IDR)')).toHaveValue('4200000');
    await expect(page.getByLabel('Tunjangan Tetap (IDR)')).toHaveValue('600000');
    await expect(page.getByLabel('BPJS TK Karyawan (IDR)')).toHaveValue('84000');
    await expect(page.getByLabel('Tanggal Berlaku (Effective From)')).toHaveValue('2026-12-01');
    await expect(page.getByText(/Kompensasi belum pernah diatur/)).toHaveCount(0);

    // Server 422 keeps the modal open and shows the backend message
    await page.getByLabel('Gaji Pokok (IDR)').fill('4500000');
    await page.getByTestId('modal-comp-submit-btn').click();
    await expect(page.getByRole('dialog').getByText('Tanggal berlaku tidak valid.')).toBeVisible();
    await expect(page.getByTestId('modal-comp-submit-btn')).toBeVisible();

    // Retry succeeds and closes the modal
    await page.getByTestId('modal-comp-submit-btn').click();
    await expect(page.getByText('Kompensasi disimpan', { exact: true })).toBeVisible();
    await expect(page.getByTestId('modal-comp-submit-btn')).toHaveCount(0);

    // Import tab: template download produces an .xlsx file
    await page.getByTestId('admin-comp-tab-import').click();
    const [template] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('admin-comp-download-template-btn').click(),
    ]);
    expect(template.suggestedFilename()).toBe('template-import-kompensasi.xlsx');

    // Non-.xlsx file is rejected client-side, submit stays disabled
    await page.getByTestId('admin-comp-import-input').setInputFiles({
      name: 'kompensasi.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('nik,gaji\n1,2'),
    });
    await expect(page.getByText('Format berkas tidak valid', { exact: true })).toBeVisible();
    await expect(page.getByTestId('admin-comp-import-submit-btn')).toBeDisabled();

    // File larger than 5 MB is rejected client-side
    await page.getByTestId('admin-comp-import-input').setInputFiles({
      name: 'besar.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
    });
    await expect(page.getByText('Ukuran berkas terlalu besar', { exact: true })).toBeVisible();
    await expect(page.getByTestId('admin-comp-import-submit-btn')).toBeDisabled();
  });

  test('Kompensasi RBAC: HRD cannot manage Super Admin compensation', async ({ page }) => {
    await mockApi(page, hrd, (route, path, method) => {
      if (path === '/employees' && method === 'GET') {
        return ok(route, [employee, superAdmin], 200, { page: 1, limit: 20, total: 2 });
      }
      return undefined;
    });

    await page.goto('/admin/potongan');
    await expect(page.getByTestId(`admin-comp-edit-${EMP_ID}`)).toBeEnabled();
    await expect(page.getByTestId(`admin-comp-edit-${ADMIN_ID}`)).toBeDisabled();
    await expect(page.getByTestId(`admin-comp-edit-${ADMIN_ID}`)).toHaveAttribute(
      'title',
      'HRD tidak diizinkan mengubah kompensasi akun Super Admin',
    );
  });

  test('Slip Gaji Admin: generate summary banner, filter, search, detail PDF, 400 published guard, and batch publish', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    let slips: Payslip[] = [
      slip({}),
      slip({
        id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
        user_id: EMP2_ID,
        employee_name: 'Siti Aminah',
        employee_code: 'PLU-002',
        net_salary_idr: 3_700_000,
      }),
      slip({
        id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',
        user_id: '6236421f-461d-47b0-a11b-72781705acc3',
        employee_name: 'Rudi Hartono',
        employee_code: 'PLU-003',
        net_salary_idr: 3_600_000,
        is_published: true,
      }),
    ];
    const budiId = slips[0]!.id;
    let publishBody: Record<string, unknown> | null = null;

    await mockApi(page, superAdmin, (route, path, method, url) => {
      if (path === '/payslips' && method === 'GET') {
        const pub = url.searchParams.get('is_published');
        const data = pub === null ? slips : slips.filter((s) => String(s.is_published) === pub);
        return ok(route, data, 200, { page: 1, limit: 20, total: data.length });
      }
      if (path === '/payslips/generate' && method === 'POST') {
        return ok(route, {
          generated_count: 2,
          skipped_published_count: 1,
          missing_compensation_count: 2,
          missing_compensation_user_ids: [EMP2_ID, '6236421f-461d-47b0-a11b-72781705acc9'],
        });
      }
      if (path === `/payslips/${budiId}` && method === 'PATCH') {
        return fail(route, 400, 'PAYSLIP_ALREADY_PUBLISHED', 'Slip gaji sudah diterbitkan dan tidak dapat diubah.');
      }
      if (path === `/payslips/${budiId}/pdf` && method === 'GET') {
        const mm = String(slips[0]!.period_month).padStart(2, '0');
        return route.fulfill({
          status: 200,
          contentType: 'application/pdf',
          headers: {
            'content-disposition': `attachment; filename="slip-gaji-PLU-001-${slips[0]!.period_year}-${mm}.pdf"`,
          },
          body: '%PDF-1.4 test payslip',
        });
      }
      if (path === '/payslips/publish' && method === 'POST') {
        publishBody = route.request().postDataJSON() as Record<string, unknown>;
        const before = slips.filter((s) => !s.is_published).length;
        slips = slips.map((s) => ({ ...s, is_published: true }));
        return ok(route, { published_count: before });
      }
      return undefined;
    });

    await page.goto('/admin/kasbon-slip');
    await expect(page.getByText('Budi Santoso', { exact: true })).toBeVisible();
    await expect(page.getByText('Rudi Hartono', { exact: true })).toBeVisible();

    // Generate summary banner surfaces skipped + missing compensation counts
    await page.getByTestId('admin-payslip-generate-btn').click();
    await page.getByRole('button', { name: 'Ya, Generate Draft' }).click();
    await expect(page.getByText(/Ringkasan Generate/)).toBeVisible();
    await expect(page.getByText(/Belum punya kompensasi:/)).toBeVisible();
    await expect(page.getByText(/Sudah terbit \(dilewati\):/)).toBeVisible();
    await page.getByRole('button', { name: 'Tutup', exact: true }).click();
    await expect(page.getByText(/Ringkasan Generate/)).toHaveCount(0);

    // Status filter: Draft hides published slips, Terbit shows only published
    const statusFilter = page.getByLabel('Filter status slip');
    await statusFilter.selectOption('draft');
    await expect(page.getByText('Rudi Hartono', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Budi Santoso', { exact: true })).toBeVisible();
    await statusFilter.selectOption('published');
    await expect(page.getByText('Budi Santoso', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Rudi Hartono', { exact: true })).toBeVisible();
    await expect(page.getByTestId('admin-payslip-edit-cccccccc-cccc-4ccc-8ccc-ccccccccccc3')).toHaveCount(0);
    await statusFilter.selectOption('');

    // Client search narrows rows on the current page
    await page.getByLabel('Cari karyawan pada halaman ini').fill('Siti');
    await expect(page.getByText('Siti Aminah', { exact: true })).toBeVisible();
    await expect(page.getByText('Budi Santoso', { exact: true })).toHaveCount(0);
    await page.getByLabel('Cari karyawan pada halaman ini').fill('');

    // Detail modal shows breakdown and downloads a PDF
    await page.getByTestId(`admin-payslip-detail-${budiId}`).click();
    const detail = page.getByRole('dialog');
    await expect(detail.getByText('Gaji Bersih Diterima')).toBeVisible();
    await expect(detail.getByText('Rp 3.895.000', { exact: true })).toBeVisible();
    const [pdf] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('modal-payslip-download-pdf-btn').click(),
    ]);
    expect(pdf.suggestedFilename()).toMatch(/^slip-gaji-PLU-001-\d{4}-\d{2}\.pdf$/);
    await detail.getByRole('button', { name: 'Tutup', exact: true }).click();

    // Backend 400 PAYSLIP_ALREADY_PUBLISHED keeps the edit modal open with the message
    await page.getByTestId(`admin-payslip-edit-${budiId}`).click();
    await page.getByLabel('Potongan Lainnya / Manual (IDR)').fill('25000');
    await page.getByTestId('modal-payslip-edit-submit-btn').click();
    await expect(
      page.getByRole('dialog').getByText('Slip gaji sudah diterbitkan dan tidak dapat diubah.'),
    ).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Batal' }).click();

    // Batch publish sends the period payload and makes every slip immutable
    await page.getByTestId('admin-payslip-publish-batch-btn').click();
    await expect(page.getByRole('heading', { name: 'Terbitkan Slip Gaji Massal?' })).toBeVisible();
    await page.getByTestId('modal-payslip-publish-confirm-btn').click();
    await expect(page.getByText('Slip gaji diterbitkan', { exact: true })).toBeVisible();
    expect(publishBody).toMatchObject({
      period_year: new Date().getFullYear(),
      period_month: new Date().getMonth() + 1,
    });
    expect(publishBody).not.toHaveProperty('payslip_ids');
    await expect(page.getByTestId(`admin-payslip-edit-${budiId}`)).toHaveCount(0);
    await expect(page.getByTestId(`admin-payslip-publish-${budiId}`)).toHaveCount(0);
  });

  test('Slip Gaji Karyawan: profile shortcut, PDF download, and month navigation', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 915 });
    const published = slip({
      is_published: true,
      other_deductions_idr: 50_000,
      net_salary_idr: 3_845_000,
      breakdown_detail: { manual_note: 'Potongan koperasi' },
    });

    await mockApi(page, employee, (route, path, method, url) => {
      if (path === '/payslips' && method === 'GET') {
        const sameMonth =
          Number(url.searchParams.get('period_month')) === published.period_month &&
          Number(url.searchParams.get('period_year')) === published.period_year;
        const data = sameMonth ? [published] : [];
        return ok(route, data, 200, { page: 1, limit: 5, total: data.length });
      }
      if (path === `/payslips/${published.id}/pdf` && method === 'GET') {
        const mm = String(published.period_month).padStart(2, '0');
        return route.fulfill({
          status: 200,
          contentType: 'application/pdf',
          headers: {
            'content-disposition': `attachment; filename="slip-gaji-PLU-001-${published.period_year}-${mm}.pdf"`,
          },
          body: '%PDF-1.4 test payslip',
        });
      }
      return undefined;
    });

    await page.goto('/m/profil');
    await page.getByRole('link', { name: /Slip Gaji & Rincian Potongan/ }).click();
    await expect(page).toHaveURL(/\/m\/slip/);
    await expect(page.getByTestId('mobile-slip-net-salary')).toContainText('Rp 3.845.000');
    await expect(page.getByText('Catatan: Potongan koperasi')).toBeVisible();

    const [pdf] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('mobile-slip-download-btn').click(),
    ]);
    expect(pdf.suggestedFilename()).toMatch(/^slip-gaji-PLU-001-\d{4}-\d{2}\.pdf$/);

    await expect(page.getByTestId('mobile-slip-next')).toBeDisabled();
    await page.getByTestId('mobile-slip-prev').click();
    await expect(page.getByText('Slip Gaji Belum Terbit')).toBeVisible();
    await expect(page.getByTestId('mobile-slip-download-btn')).toHaveCount(0);
    await page.getByTestId('mobile-slip-next').click();
    await expect(page.getByTestId('mobile-slip-net-salary')).toBeVisible();
  });

  test('Rekrutmen stays disabled in the HR menu and renders the disabled state', async ({ page }) => {
    await mockApi(page, superAdmin, () => undefined);

    await page.goto('/admin/dashboard');
    const nav = page.getByRole('navigation', { name: 'Menu Admin HRIS' });
    await expect(nav.locator('[aria-disabled=true]').filter({ hasText: 'Rekrutmen' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Rekrutmen' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Kompensasi & BPJS' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Slip Gaji' })).toBeVisible();

    await page.goto('/admin/rekrutmen');
    await expect(page.getByRole('heading', { name: 'Rekrutmen (Dinonaktifkan)' })).toBeVisible();
  });
});

for (const user of [employee, hrd, superAdmin]) {
  test(`PDF laporan harian melalui halaman ${user.role}`, async ({ page }) => {
    const id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const photoUrl = '/test-document-photo';
    const photoBlocked = user.role === 'HRD';
    await page.route('**/test-document-photo', route => photoBlocked
      ? route.fulfill({ status: 403 })
      : route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><rect width="64" height="48" fill="#145566"/></svg>' }));

    const report = {
      id, employee_name: employee.full_name, employee_code: employee.employee_code, satker_name: site.name,
      report_date: '2026-12-23', submitted_at: '2026-12-23T02:00:00Z', status: 'SUBMITTED',
      summary: 'Apel pagi Nguyễn 张伟 ✅', item_count: 1,
    };
    await mockApi(page, user, (route, path, method, url) => {
      if (method !== 'GET') return undefined;
      expect(url.searchParams.has('format')).toBe(false);
      if (path === '/daily-reports') return ok(route, [report], 200, { page: 1, limit: 20, total: 1 });
      if (path === '/daily-reports/settings') return ok(route, { backdate_enabled: false,
        min_allowed_date: report.report_date, max_allowed_date: report.report_date });
      if (path === `/daily-reports/${id}`) {
        return ok(route, { ...report, items: [{ sort_order: 1, activity_time: '08:00 WITA',
          description: report.summary, photo_key: 'test-photo', photo_url: photoUrl }] });
      }
      if (photoBlocked && path === `/daily-reports/${id}/pdf`) {
        return route.fulfill({
          contentType: 'application/pdf',
          headers: { 'content-disposition': 'attachment; filename="laporan-resmi.pdf"' },
          body: '%PDF-1.4 fixture',
        });
      }
      return undefined;
    });
    const mobile = user.role === 'EMPLOYEE';
    await page.goto(mobile ? '/m/laporan' : '/admin/laporan');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: mobile ? 'Unduh PDF' : 'PDF', exact: true }).first().click(),
    ]);
    expect(download.suggestedFilename()).toBe('laporan-harian-2026-12-23-bbbbbbbb.pdf');
    await expect(page.getByRole('link', { name: 'Buka dokumen' })).toBeVisible();
    const stream = await download.createReadStream();
    const chunks = [];
    for await (const chunk of stream!) chunks.push(chunk);
    const pdf = Buffer.concat(chunks);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    if (!photoBlocked) expect(pdf.includes(Buffer.from('/Subtype /Image'))).toBe(true);
  });
}
