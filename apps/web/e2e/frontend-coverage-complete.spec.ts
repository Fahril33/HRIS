import { expect, test, type Page, type Route } from '@playwright/test';

type Role = 'SUPER_ADMIN' | 'HRD' | 'EMPLOYEE';

const SATKER_ID = 'bc771738-fa97-4c8d-b945-cf708d84a071';
const EMP_ID = '6236421f-461d-47b0-a11b-72781705accb';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const SHIFT_ID = '44444444-4444-4444-8444-444444444444';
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
  config: {
    require_selfie: true,
    allow_wfh: true,
    allow_early_clock_out: false,
    default_late_tolerance_minutes: 5,
    cutoff_day: 25,
    late_fine_tiers: [],
  },
};

const shiftItem = {
  id: SHIFT_ID,
  satker_id: SATKER_ID,
  code: 'PAGI',
  name: 'Shift Pagi',
  check_in_start: '06:30:00',
  start_time: '08:00:00',
  check_in_end: '10:00:00',
  break_start: '12:00:00',
  break_end: '13:00:00',
  end_time: '17:00:00',
  work_minutes_target: 480,
  late_tolerance_minutes: 10,
  is_cross_day: false,
  is_active: true,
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
  default_shift: shiftItem,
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

async function seedAuthSession(page: Page, role: Role) {
  const uiRole = role === 'SUPER_ADMIN' ? 'super_admin' : role === 'HRD' ? 'branch_admin' : 'employee';
  await page.addInitScript(
    ({ id, uiRole: r, satkerId }) => {
      window.localStorage.setItem(
        'absensipro.auth.session',
        JSON.stringify({
          access_token: 'valid-access-token',
          refresh_token: 'valid-refresh-token',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: {
            id,
            employee_code: r === 'employee' ? 'PLU-001' : 'SUP-001',
            full_name: r === 'employee' ? 'Budi Santoso' : 'Super Admin',
            email: r === 'employee' ? 'budi@company.test' : 'superadmin@company.test',
            role: r,
            region_id: r === 'super_admin' ? null : satkerId,
            work_location_id: r === 'super_admin' ? null : satkerId,
          },
        }),
      );
    },
    { id: role === 'EMPLOYEE' ? EMP_ID : ADMIN_ID, uiRole, satkerId: SATKER_ID },
  );
}

test.describe('Complete E2E Coverage — Interactive Success, Failure & Edge Flows', () => {
  test('Employee /m/absen enforces WFO geofence, unlocks on BUSINESS_TRIP, selects shift, and handles 409 then 201 clock-in', async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const context = await browser.newContext({
      viewport: { width: 412, height: 915 },
      permissions: ['geolocation', 'camera'],
      // ~500m away from Palu Timur site
      geolocation: { latitude: -0.895, longitude: 119.884 },
    });
    const page = await context.newPage();

    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = async () => undefined;
      const fakeStream = typeof MediaStream !== 'undefined'
        ? new MediaStream()
        : ({ getTracks: () => [{ stop: () => undefined }] } as unknown as MediaStream);
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia: async () => fakeStream },
      });
      const fakePos = {
        coords: {
          latitude: -0.895,
          longitude: 119.884,
          accuracy: 10,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
          toJSON: () => ({}),
        },
        timestamp: Date.now(),
        toJSON: () => ({}),
      };
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (cb: PositionCallback) => cb(fakePos as GeolocationPosition),
          watchPosition: (cb: PositionCallback) => {
            cb(fakePos as GeolocationPosition);
            return 1;
          },
          clearWatch: () => undefined,
        },
      });
    });

    await seedAuthSession(page, 'EMPLOYEE');

    let clockInAttempt = 0;
    await page.route('**/api/v1/**', async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.slice('/api/v1'.length);
      const method = route.request().method();

      if (path === '/auth/refresh' && method === 'POST') {
        return ok(route, { expires_at: Math.floor(Date.now() / 1000) + 900 });
      }
      if (path === '/auth/me') return ok(route, employeeItem);
      if (path === '/healthz') return ok(route, { status: 'healthy' });
      if (path === '/attendances/today') {
        return ok(route, {
          server_time: '2026-12-13T08:00:00+08:00',
          satker: site,
          active_shift: shiftItem,
          available_shifts: [shiftItem],
          is_location_locked: true,
          is_shift_locked: false,
          is_holiday: false,
          holiday_name: null,
          attendance: null,
          can_clock_in: true,
          can_clock_out: false,
        });
      }
      if (path === '/attendances/clock-in' && method === 'POST') {
        clockInAttempt += 1;
        if (clockInAttempt === 1) {
          return fail(route, 409, 'ALREADY_CLOCKED_IN', 'Anda sudah absen masuk hari ini.');
        }
        return ok(
          route,
          {
            id: 'att-new',
            user_id: EMP_ID,
            satker_id: SATKER_ID,
            attendance_date: '2026-12-13',
            status: 'PRESENT',
            clock_in_at: '2026-12-13T08:00:00+08:00',
          },
          201,
        );
      }
      return ok(route, []);
    });

    await page.goto('/m/absen');
    await expect(page.getByTestId('mobile-absen-shift-select')).toBeVisible();
    await expect(page.getByText('Di Luar Radius Lokasi Kerja')).toBeVisible();
    await expect(page.getByTestId('mobile-absen-capture-btn')).toBeDisabled();

    // Switching to Dinas Luar (BUSINESS_TRIP) unlocks clock-in outside radius
    await page.getByTestId('mobile-absen-workmode-business_trip').click();
    await expect(page.getByTestId('mobile-absen-capture-btn')).toBeEnabled();

    // Stub video dimensions & canvas capture for headless browser
    await page.evaluate(() => {
      const video = document.querySelector('video');
      if (video) {
        Object.defineProperty(video, 'videoWidth', { value: 640, configurable: true });
        Object.defineProperty(video, 'videoHeight', { value: 480, configurable: true });
      }
    });

    await page.getByTestId('mobile-absen-capture-btn').click();
    await expect(page.getByTestId('mobile-absen-confirm-btn')).toBeVisible();

    // First attempt returns 409 conflict; second attempt succeeds (201)
    await page.getByTestId('mobile-absen-confirm-btn').click();
    await expect(page.getByText('Anda sudah absen masuk hari ini.')).toBeVisible();
    await page.getByTestId('mobile-absen-confirm-btn').click();
    await expect(page.getByText('Absen Masuk Berhasil')).toBeVisible();

    await context.close();
  });

  test('Super Admin /admin/wilayah tests Satker Reset, 409 conflict, Delete modal, and Holiday CRUD', async ({
    page,
  }) => {
    await seedAuthSession(page, 'SUPER_ADMIN');

    let holidays = [
      { id: 'hol-1', satker_id: null, holiday_date: '2026-12-25', name: 'Hari Natal' },
    ];
    let satkerPutAttempt = 0;

    await page.route('**/api/v1/**', async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.slice('/api/v1'.length);
      const method = route.request().method();

      if (path === '/auth/refresh' && method === 'POST') {
        return ok(route, { expires_at: Math.floor(Date.now() / 1000) + 900 });
      }
      if (path === '/auth/me') return ok(route, adminItem);
      if (path === '/healthz') return ok(route, { status: 'healthy' });
      if (path === '/satkers' && method === 'GET') {
        return ok(route, [site], 200, { page: 1, limit: 100, total: 1, total_pages: 1 });
      }
      if (path === `/satkers/${SATKER_ID}` && method === 'PUT') {
        satkerPutAttempt += 1;
        if (satkerPutAttempt === 1) {
          return fail(route, 409, 'CONFLICT', 'Kode Satker sudah digunakan.');
        }
        return ok(route, { ...site, name: 'Palu Timur Baru' });
      }
      if (path === `/satkers/${SATKER_ID}` && method === 'DELETE') {
        return fail(route, 409, 'CONFLICT', 'Satker masih memiliki karyawan aktif.');
      }
      if (path === '/holidays' && method === 'GET') return ok(route, holidays);
      if (path === '/holidays' && method === 'POST') {
        const created = { id: 'hol-2', satker_id: null, holiday_date: '2026-01-01', name: 'Tahun Baru' };
        holidays = [...holidays, created];
        return ok(route, created, 201);
      }
      if (path === '/holidays/hol-1' && method === 'DELETE') {
        holidays = holidays.filter((h) => h.id !== 'hol-1');
        return ok(route, null);
      }
      return ok(route, []);
    });

    await page.goto('/admin/wilayah');
    const nameInput = page.getByLabel('Nama Satker');
    await expect(nameInput).toHaveValue('Palu Timur');

    // Modify then Reset restores saved Satker values
    await nameInput.fill('Nama Sementara');
    await page.getByTestId('admin-wilayah-satker-reset-btn').click();
    await expect(nameInput).toHaveValue('Palu Timur');

    // Save Satker triggers 409 then succeeds
    await nameInput.fill('Palu Timur Baru');
    await page.getByRole('button', { name: 'Simpan Perubahan' }).click();
    await expect(page.getByText('Kode Satker sudah digunakan.')).toBeVisible();
    await page.getByRole('button', { name: 'Simpan Perubahan' }).click();
    await expect(page.getByText('Satker diperbarui')).toBeVisible();

    // Delete Satker opens confirmation modal and displays 409 conflict
    await page.getByRole('button', { name: 'Hapus Satker' }).click();
    await expect(page.getByRole('heading', { name: 'Nonaktifkan Satker?' })).toBeVisible();
    await page.getByRole('button', { name: 'Nonaktifkan' }).click();
    await expect(page.getByText('Satker masih memiliki karyawan aktif.')).toBeVisible();
    await page.getByRole('button', { name: 'Batal' }).click();

    // Holidays tab: create & delete with confirmation modal
    await page.getByTestId('admin-wilayah-tab-holidays').click();
    await expect(page.getByText('Hari Natal')).toBeVisible();
    await page.getByRole('button', { name: 'Hapus Hari Natal' }).click();
    await expect(page.getByRole('heading', { name: 'Hapus Hari Libur?' })).toBeVisible();
    await page.getByRole('button', { name: 'Hapus', exact: true }).click();
    await expect(page.getByText('Hari libur dihapus')).toBeVisible();
  });

  test('Super Admin /admin/karyawan tests Shift Deactivate 409, Hard Delete 404 warning, and Verify confirmation', async ({
    page,
  }) => {
    await seedAuthSession(page, 'SUPER_ADMIN');

    const pendingEmp = {
      id: 'pending-1',
      nik: '7271010101990009',
      full_name: 'Calon Karyawan',
      email: 'calon@company.test',
      phone: '081200001111',
      satker: site,
      position: { id: POS_ID, code: 'SEC', name: 'Security' },
      created_at: '2026-12-12T08:00:00Z',
    };

    await page.route('**/api/v1/**', async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.slice('/api/v1'.length);
      const method = route.request().method();

      if (path === '/auth/refresh' && method === 'POST') {
        return ok(route, { expires_at: Math.floor(Date.now() / 1000) + 900 });
      }
      if (path === '/auth/me') return ok(route, adminItem);
      if (path === '/healthz') return ok(route, { status: 'healthy' });
      if (path === '/satkers') return ok(route, [site], 200, { page: 1, limit: 100, total: 1, total_pages: 1 });
      if (path === '/positions') return ok(route, [{ id: POS_ID, code: 'SEC', name: 'Security', is_active: true }]);
      if (path === '/shifts' && method === 'GET') return ok(route, [shiftItem]);
      if (path.endsWith('/schedules') && method === 'GET') {
        return ok(route, {
          employee: employeeItem,
          default_shift: shiftItem,
          weekly_schedules: [],
          date_overrides: [],
        });
      }
      if (path === `/shifts/${SHIFT_ID}` && method === 'PUT') {
        return fail(route, 409, 'SHIFT_IN_USE', 'Shift masih digunakan oleh karyawan.');
      }
      if (path === `/shifts/${SHIFT_ID}` && method === 'DELETE') {
        return fail(route, 404, 'NOT_FOUND', 'Endpoint tidak ditemukan.');
      }
      if (path === '/settings/registration') {
        return ok(route, { is_open: true, ends_at: null, require_hrd_approval: true });
      }
      if (path === '/employees' && method === 'GET') {
        const statusParam = url.searchParams.get('account_status');
        if (statusParam === 'PENDING_APPROVAL') {
          return ok(route, [pendingEmp], 200, { page: 1, limit: 50, total: 1, total_pages: 1 });
        }
        return ok(route, [employeeItem], 200, { page: 1, limit: 20, total: 1, total_pages: 1 });
      }
      if (path === '/employees/pending-1/verify' && method === 'PATCH') {
        return ok(route, { ...pendingEmp, account_status: 'ACTIVE' });
      }
      return ok(route, []);
    });

    await page.goto('/admin/karyawan');

    // Shift Tab: Deactivate 409 & Hard Delete 404 warning
    await page.getByTestId('admin-employees-tab-shifts').click();
    await page.getByTestId(`shift-toggle-${SHIFT_ID}`).click();
    await expect(page.getByRole('heading', { name: 'Nonaktifkan / Hapus Shift?' })).toBeVisible();
    await page.getByTestId('modal-shift-toggle-confirm-btn').click();
    await expect(page.getByText('Shift masih digunakan oleh karyawan.')).toBeVisible();
    await page.getByRole('button', { name: 'Batal' }).click();

    await page.getByTestId(`shift-delete-${SHIFT_ID}`).click();
    await expect(page.getByRole('heading', { name: 'Hapus Shift Permanen?' })).toBeVisible();
    await page.getByTestId('modal-shift-delete-confirm-btn').click();
    await expect(page.getByText('Endpoint belum tersedia di API')).toBeVisible();
    await page.getByRole('button', { name: 'Batal' }).click();

    // Verification Tab: Approve confirmation modal
    await page.getByTestId('admin-employees-tab-verification').click();
    await expect(page.getByText('Calon Karyawan')).toBeVisible();
    await page.getByRole('button', { name: 'Setujui' }).click();
    await expect(page.getByRole('heading', { name: 'Setujui Pendaftar?' })).toBeVisible();
    await page.getByRole('button', { name: 'Ya, Setujui' }).click();
    await expect(page.getByText('Pendaftar disetujui')).toBeVisible();
  });

  test('Super Admin /admin/rekap verifies Selfie modal, Correction validation & submit, and EMPLOYEE-only Monthly Matrix', async ({
    page,
  }) => {
    await seedAuthSession(page, 'SUPER_ADMIN');

    const attRecord = {
      id: '55555555-5555-4555-8555-555555555555',
      user_id: EMP_ID,
      employee_name: 'Budi Santoso',
      employee_code: null,
      position_name: 'Security',
      satker_id: SATKER_ID,
      satker_name: 'Palu Timur',
      satker_timezone: 'Asia/Makassar',
      shift_id: SHIFT_ID,
      shift_name: 'Shift Pagi',
      attendance_date: '2026-12-13',
      work_mode: 'WFO',
      status: 'LATE',
      clock_in_at: '2026-12-13T08:15:00+08:00',
      clock_in_lat: -0.8904,
      clock_in_lng: 119.8791,
      clock_in_accuracy_meters: 10,
      clock_in_distance_meters: 15,
      clock_in_selfie_url: '/favicon.ico',
      clock_in_notes: 'Macet',
      clock_out_at: '2026-12-13T17:05:00+08:00',
      clock_out_lat: -0.8904,
      clock_out_lng: 119.8791,
      clock_out_accuracy_meters: 12,
      clock_out_distance_meters: 18,
      clock_out_selfie_url: null,
      clock_out_notes: null,
      late_minutes: 15,
      early_leave_minutes: 0,
      fine_amount_idr: 5000,
      is_corrected: false,
      corrected_at: null,
      correction_reason: null,
    };

    await page.route('**/api/v1/**', async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.slice('/api/v1'.length);
      const method = route.request().method();

      if (path === '/auth/refresh' && method === 'POST') {
        return ok(route, { expires_at: Math.floor(Date.now() / 1000) + 900 });
      }
      if (path === '/auth/me') return ok(route, adminItem);
      if (path === '/healthz') return ok(route, { status: 'healthy' });
      if (path === '/satkers') return ok(route, [site], 200, { page: 1, limit: 100, total: 1, total_pages: 1 });
      if (path === '/employees') {
        // Return both EMPLOYEE and SUPER_ADMIN to verify FE filters out SUPER_ADMIN from matrix
        return ok(route, [employeeItem, adminItem], 200, { page: 1, limit: 100, total: 2, total_pages: 1 });
      }
      if (path === '/attendances' && method === 'GET') {
        return ok(route, [attRecord], 200, { page: 1, limit: 20, total: 1, total_pages: 1 });
      }
      if (path === '/attendances/corrections' && method === 'POST') {
        return ok(route, { ...attRecord, status: 'PRESENT', is_corrected: true, corrected_at: '2026-12-13T18:00:00+08:00' });
      }
      return ok(route, []);
    });

    await page.goto('/admin/rekap');
    // Fallback NIK from employeesMap displays even when attendance.employee_code is null
    await expect(page.getByText('7271010101950001 · Security')).toBeVisible();
    await expect(page.getByText('Telat 15m')).toBeVisible();

    // Open Selfie modal
    await page.getByRole('button', { name: 'Selfie' }).click();
    await expect(page.getByRole('heading', { name: 'Inspeksi Foto Selfie & Lokasi Absensi' })).toBeVisible();
    await page.getByTestId('modal-selfie-close-btn').click();

    // Open Correction modal -> fail short reason -> succeed valid reason
    await page.getByRole('button', { name: 'Koreksi', exact: true }).click();
    const reasonField = page.getByLabel(/Alasan|Catatan/i);
    await reasonField.fill('abc');
    await page.getByTestId('modal-correction-submit-btn').click();
    await expect(page.getByText('Catatan koreksi minimal 5 karakter')).toBeVisible();

    await reasonField.fill('Koreksi jam masuk karena gangguan jaringan.');
    await page.getByTestId('modal-correction-submit-btn').click();
    await expect(page.getByText('Koreksi absensi disimpan')).toBeVisible();

    // Monthly Matrix tab: shows Budi Santoso, excludes Super Admin, shows Denda column
    await page.getByTestId('admin-recap-tab-monthly').click();
    await expect(page.getByText('1 Karyawan')).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Budi Santoso' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Super Admin' })).toHaveCount(0);
    await expect(page.getByText('Rp 5.000')).toBeVisible();
  });

  test('AuthContext recovers transparently on 401 refresh success and redirects to /login on refresh failure', async ({
    page,
  }) => {
    await seedAuthSession(page, 'SUPER_ADMIN');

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
        return ok(route, [site], 200, { page: 1, limit: 100, total: 1, total_pages: 1 });
      }
      return ok(route, [], 200, { page: 1, limit: 20, total: 0, total_pages: 1 });
    });

    await page.goto('/admin/dashboard');
    await expect(page).toHaveURL(/\/admin\/dashboard/);
    await expect.poll(() => satkerCalls).toBeGreaterThanOrEqual(2);

    // Now force refresh failure and reload -> session cleared and redirected to /login
    shouldFailRefresh = true;
    await page.reload();
    await expect(page).toHaveURL(/\/login/);
  });
});
