import { expect, test, type Page, type Route } from '@playwright/test';

const SATKER_ID = 'bc771738-fa97-4c8d-b945-cf708d84a071';
const POS_ID = '67cc7476-0edf-4640-b7e1-759dc81d685d';
const SHIFT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const EMP_ID = '6236421f-461d-47b0-a11b-72781705accb';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function ok(
  route: Route,
  data: unknown,
  status = 200,
  meta?: { page: number; limit: number; total: number },
) {
  const payload: Record<string, unknown> = { success: true, data };
  if (meta) {
    payload.meta = {
      ...meta,
      total_pages: meta.total === 0 ? 0 : Math.ceil(meta.total / meta.limit),
    };
  }
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(payload),
  });
}

async function mockAuthUser(
  page: Page,
  role: 'SUPER_ADMIN' | 'EMPLOYEE',
  extraHandler: (route: Route, path: string, method: string, url: URL) => Promise<void> | void,
) {
  const me =
    role === 'SUPER_ADMIN'
      ? {
          id: ADMIN_ID,
          full_name: 'Admin Wave 1',
          email: 'admin.wave1@company.test',
          role: 'SUPER_ADMIN',
          account_status: 'ACTIVE',
          is_active: true,
        }
      : {
          id: EMP_ID,
          nik: '7271031108950003',
          employee_code: 'EMP-001',
          full_name: 'Karyawan Wave 1',
          email: 'emp.wave1@company.test',
          role: 'EMPLOYEE',
          account_status: 'ACTIVE',
          is_active: true,
          satker_id: SATKER_ID,
          satker: { id: SATKER_ID, code: 'PLU', name: 'Palu Timur', timezone: 'Asia/Makassar' },
        };

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const method = req.method();

    if (path === '/auth/refresh' && method === 'POST') {
      return ok(route, { expires_at: Math.floor(Date.now() / 1000) + 900 });
    }
    if (path === '/auth/me' && method === 'GET') {
      return ok(route, me);
    }
    if (path === '/healthz' && method === 'GET') {
      return ok(route, { status: 'healthy' });
    }
    if (path === '/sync/versions' && method === 'GET') {
      return ok(route, {
        domains: {
          attendance: 1,
          daily_reports: 1,
          leave_requests: 1,
          employees: 1,
          satkers: 1,
          leaderboard: 1,
          dashboard: 1,
        },
        server_time: '2026-12-30T08:00:00+08:00',
      });
    }
    if (path === '/satkers' && method === 'GET') {
      return ok(
        route,
        [
          {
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
              allow_business_trip: true,
              allow_early_clock_out: false,
              default_late_tolerance_minutes: 5,
              cutoff_day: 25,
              late_fine_tiers: [{ min_minutes: 1, max_minutes: 15, amount_idr: 15000 }],
            },
          },
        ],
        200,
        { page: 1, limit: 100, total: 1 },
      );
    }

    return extraHandler(route, path, method, url);
  });
}

test.describe('Wave 1 Updates — Admin & Employee End-to-End Flows', () => {
  test('Employee views hide leave quota counts and holiday counters, while unavailable clock-in opens modal', async ({
    page,
  }) => {
    await mockAuthUser(page, 'EMPLOYEE', async (route, path, method) => {
      if (path === '/attendances/today' && method === 'GET') {
        return ok(route, {
          server_time: '2026-12-30T05:00:00+08:00',
          satker: {
            id: SATKER_ID,
            code: 'PLU',
            name: 'Palu Timur',
            timezone: 'Asia/Makassar',
            latitude: -0.8904,
            longitude: 119.8791,
            radius_meters: 150,
            config: { allow_wfh: true, allow_business_trip: true, require_selfie: true },
          },
          active_shift: {
            id: SHIFT_ID,
            code: 'PAGI',
            name: 'Shift Pagi',
            start_time: '08:00:00',
            end_time: '17:00:00',
          },
          available_shifts: [],
          is_location_locked: true,
          is_shift_locked: true,
          is_holiday: false,
          holiday_name: null,
          attendance: null,
          can_clock_in: false,
          can_clock_out: false,
        });
      }
      if (path === '/attendances' && method === 'GET') {
        return ok(route, [], 200, { page: 1, limit: 100, total: 0 });
      }
      if (path === '/leave-types' && method === 'GET') {
        return ok(route, [
          {
            id: 'lt-1',
            code: 'CT',
            name: 'Cuti Tahunan',
            default_annual_quota: 12,
            is_paid: true,
            requires_superadmin: false,
            is_active: true,
          },
        ]);
      }
      if (path === '/leave-requests' && method === 'GET') {
        return ok(route, [], 200, { page: 1, limit: 50, total: 0 });
      }
      if (path === '/daily-reports' && method === 'GET') {
        return ok(route, [], 200, { page: 1, limit: 15, total: 0 });
      }
      if (path === '/leaderboard' && method === 'GET') {
        return ok(route, {
          period: '2026-12',
          scope: 'satker',
          satker: { id: SATKER_ID, name: 'Palu Timur' },
          rules: { attendance_weight: 60, daily_report_weight: 40, min_present_days: 5 },
          generated_at: '2026-12-30T05:00:00+08:00',
          entries: [],
          my_rank: null,
        });
      }
      return ok(route, []);
    });

    // 1. /m/absen: disabled-looking CTA stays clickable and opens info modal
    await page.goto('/m/absen');
    const captureBtn = page.getByTestId('mobile-absen-capture-btn');
    await expect(captureBtn).toHaveAttribute('aria-disabled', 'true');
    // Playwright's default click() treats aria-disabled="true" as non-actionable;
    // force:true mirrors a real user tapping the clickable aria-disabled button.
    await captureBtn.click({ force: true });
    await expect(page.getByTestId('mobile-absen-unavailable-modal')).toBeVisible();
    await page.keyboard.press('Escape');

    // 2. /m/riwayat: no leave count / quota visible
    await page.goto('/m/riwayat');
    await expect(page.getByText('Hadir & Jam Kerja')).toBeVisible();
    await expect(page.getByText('Izin / Cuti')).toHaveCount(0);

    // 3. /m/ess: no quota summary card and no quota text inside dropdown options
    await page.goto('/m/ess');
    await expect(page.getByTestId('mobile-ess-header')).toBeVisible();
    await expect(page.getByTestId('mobile-ess-quota-summary')).toHaveCount(0);
    await page.getByTestId('mobile-ess-create-btn').click();
    await expect(page.getByLabel('Jenis Cuti / Izin')).not.toContainText('Kuota 12');
  });

  test('Admin Wave 1 flows: ESS row click detail, daily report photo zoom, inline selfie thumbs, fine tiers, auto-gen codes, and completeness badge', async ({
    page,
  }) => {
    let savedFineTiersCount = 0;

    await mockAuthUser(page, 'SUPER_ADMIN', async (route, path, method) => {
      if (path === '/leave-requests' && method === 'GET') {
        return ok(
          route,
          [
            {
              id: 'ess-row-1',
              request_number: 'LV-202612-0099',
              user_id: EMP_ID,
              employee_name: 'Andi Pratama Palu',
              employee_code: 'EMP-001',
              satker_id: SATKER_ID,
              satker_name: 'Palu Timur',
              category: 'LEAVE',
              leave_type_id: 'lt-1',
              leave_type_name: 'Cuti Tahunan',
              start_date: '2026-12-30',
              end_date: '2026-12-31',
              total_days: 2,
              reason: 'Keperluan keluarga besar di luar kota.',
              status: 'PENDING_SUPERADMIN',
              created_at: '2026-12-30T01:00:00Z',
              updated_at: '2026-12-30T01:00:00Z',
            },
          ],
          200,
          { page: 1, limit: 20, total: 1 },
        );
      }
      if (path === '/daily-reports' && method === 'GET') {
        return ok(
          route,
          [
            {
              id: 'rep-1',
              user_id: EMP_ID,
              employee_name: 'Andi Pratama Palu',
              employee_code: 'EMP-001',
              satker_name: 'Palu Timur',
              report_date: '2026-12-30',
              summary: 'Patroli pagi dan pengecekan gerbang utama.',
              status: 'SUBMITTED',
              items_count: 1,
            },
          ],
          200,
          { page: 1, limit: 20, total: 1 },
        );
      }
      if (path === '/daily-reports/rep-1' && method === 'GET') {
        return ok(route, {
          id: 'rep-1',
          user_id: EMP_ID,
          employee_name: 'Andi Pratama Palu',
          employee_code: 'EMP-001',
          satker_name: 'Palu Timur',
          report_date: '2026-12-30',
          summary: 'Patroli pagi dan pengecekan gerbang utama.',
          status: 'SUBMITTED',
          items: [
            {
              id: 'item-1',
              activity_time: '08:30',
              description: 'Pengecekan pos jaga depan',
              photo_url: TINY_PNG_DATA_URL,
            },
          ],
        });
      }
      if (path === '/attendances' && method === 'GET') {
        return ok(
          route,
          [
            {
              id: 'att-1',
              user_id: EMP_ID,
              satker_id: SATKER_ID,
              attendance_date: '2026-12-30',
              clock_in_at: '2026-12-30T08:05:00+08:00',
              clock_out_at: '2026-12-30T17:02:00+08:00',
              clock_in_selfie_url: TINY_PNG_DATA_URL,
              clock_out_selfie_url: TINY_PNG_DATA_URL,
              status: 'PRESENT',
              late_minutes: 0,
              fine_amount_idr: 0,
              work_mode: 'WFO',
              employee: { id: EMP_ID, full_name: 'Andi Pratama Palu', employee_code: 'EMP-001' },
            },
          ],
          200,
          { page: 1, limit: 20, total: 1 },
        );
      }
      if (path === `/satkers/${SATKER_ID}` && method === 'PUT') {
        const body = route.request().postDataJSON() as {
          config?: { late_fine_tiers?: unknown[] };
        };
        savedFineTiersCount = body.config?.late_fine_tiers?.length ?? 0;
        return ok(route, { id: SATKER_ID, ...body });
      }
      if (path === '/employees' && method === 'GET') {
        return ok(
          route,
          [
            {
              id: EMP_ID,
              nik: '7271031108950003',
              employee_code: 'EMP-001',
              full_name: 'Andi Pratama Palu',
              email: 'andi@company.test',
              phone: null,
              role: 'EMPLOYEE',
              account_status: 'ACTIVE',
              is_active: true,
              satker_id: SATKER_ID,
              satker: { id: SATKER_ID, code: 'PLU', name: 'Palu Timur' },
              position: { id: POS_ID, code: 'SEC', name: 'Security' },
              default_shift: { id: SHIFT_ID, code: 'PAGI', name: 'Shift Pagi' },
              join_date: '2026-01-01',
            },
          ],
          200,
          { page: 1, limit: 20, total: 1 },
        );
      }
      if (path === '/positions' && method === 'GET') {
        return ok(route, [{ id: POS_ID, code: 'SEC', name: 'Security', is_active: true }]);
      }
      if (path === '/shifts' && method === 'GET') {
        return ok(route, [
          {
            id: SHIFT_ID,
            satker_id: SATKER_ID,
            code: 'PAGI',
            name: 'Shift Pagi',
            start_time: '08:00:00',
            end_time: '17:00:00',
            is_active: true,
          },
        ]);
      }
      return ok(route, []);
    });

    // 1. ESS table row click opens detail modal
    await page.goto('/admin/ess');
    await page.getByText('Andi Pratama Palu').first().click();
    const essDetailModal = page.getByTestId('admin-ess-detail-modal');
    await expect(essDetailModal).toBeVisible();
    await expect(essDetailModal.getByText('Keperluan keluarga besar di luar kota.')).toBeVisible();
    await page.keyboard.press('Escape');

    // 2. Daily Report detail modal + photo zoom lightbox
    await page.goto('/admin/laporan');
    await page.getByRole('button', { name: 'Detail' }).first().click();
    await expect(page.getByText('Pengecekan pos jaga depan')).toBeVisible();
    await page.getByRole('button', { name: 'Perbesar foto kegiatan 1' }).click();
    await expect(page.getByText('Dokumentasi Kegiatan (08:30)')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // 3. Attendance Recap inline selfie thumbnails
    await page.goto('/admin/rekap');
    await expect(page.getByRole('button', { name: /Selfie masuk Andi Pratama Palu/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Selfie pulang Andi Pratama Palu/i })).toBeVisible();

    // 4. Wilayah & Geofence: Auto-generate code + Late Fine Tiers editor
    await page.goto('/admin/wilayah');
    await expect(page.getByTestId('admin-wilayah-fine-tiers')).toBeVisible();
    await page.getByTestId('admin-wilayah-add-tier-btn').click();
    await page.getByTestId('admin-wilayah-autogen-code-btn').click();
    await page.getByRole('button', { name: /Simpan Perubahan/i }).click();
    await expect.poll(() => savedFineTiersCount).toBe(2);

    // 5. Employees & Shifts: Completeness column + Auto-generate employee code
    await page.goto('/admin/karyawan');
    await expect(page.getByText('Kurang 1')).toBeVisible();
    await page.getByRole('button', { name: /Tambah Karyawan/i }).click();
    await page.getByTestId('emp-autogen-code-btn').click();
    await expect(page.locator('#emp-code-input')).not.toHaveValue('');
  });
});
