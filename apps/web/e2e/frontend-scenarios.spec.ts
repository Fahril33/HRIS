import { expect, test, type Page, type Route } from '@playwright/test';

type Role = 'SUPER_ADMIN' | 'HRD' | 'EMPLOYEE' | 'guest';

const site = {
  id: 'bc771738-fa97-4c8d-b945-cf708d84a071',
  code: 'PLU',
  name: 'Palu Timur',
  address: 'Palu',
  timezone: 'Asia/Makassar',
  latitude: -0.8904,
  longitude: 119.8791,
  radius_meters: 125,
  config: { allow_wfh: true },
};
const position = { id: '67cc7476-0edf-4640-b7e1-759dc81d685d', name: 'Pengawas' };
const today = {
  server_time: '2026-12-14T08:00:00+08:00',
  satker: site,
  available_shifts: [],
  active_shift: null,
  attendance: null,
  can_clock_in: false,
  can_clock_out: false,
  is_location_locked: true,
  is_shift_locked: true,
  is_holiday: false,
};

function ok(route: Route, data: unknown) {
  return route.fulfill({ json: { success: true, data } });
}

// Intercept at the browser so form submissions and simulated failures never reach the database.
async function mockBackend(page: Page, role: Role) {
  const lists = ['/employees', '/shifts', '/positions', '/holidays', '/attendances'];
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.slice('/api/v1'.length);
    if (
      (path === '/auth/refresh' && route.request().method() === 'POST') ||
      (path === '/auth/me' && route.request().method() === 'GET')
    ) {
      if (role === 'guest') return route.fulfill({ status: 401, json: { success: false } });
      if (path === '/auth/refresh')
        return ok(route, { expires_at: Math.floor(Date.now() / 1000) + 900 });
      return ok(route, {
        id: '6236421f-461d-47b0-a11b-72781705accb',
        full_name: 'Pegawai Palu',
        employee_code: 'PLU-001',
        role,
        account_status: 'ACTIVE',
        position,
        satker: role === 'SUPER_ADMIN' ? null : site,
      });
    }
    if (route.request().method() === 'GET') {
      if (path === '/auth/registration-options') return ok(route, { is_open: false });
      if (path === '/settings/registration')
        return ok(route, { is_open: false, ends_at: null, require_hrd_approval: true });
      if (path === '/healthz') return ok(route, { status: 'healthy' });
      if (path === '/satkers') return ok(route, [site]);
      if (path === '/attendances/today') return ok(route, today);
      if (lists.includes(path)) return ok(route, []);
    }
    throw new Error('Unexpected mock request: ' + route.request().method() + ' ' + path);
  });
}

const adminPages = [
  ['Dashboard', '/admin/dashboard', 'admin-dashboard-date-input'],
  ['Satker', '/admin/wilayah', 'admin-wilayah-tab-geofencing'],
  ['Karyawan & Shift', '/admin/karyawan', 'admin-employees-tab-list'],
  ['Rekap Absensi', '/admin/rekap', 'admin-recap-tab-daily'],
] as const;
const disabledAdmin = [
  ['Pengajuan ESS', '/admin/ess', 'Persetujuan Cuti & Sakit (Tahap 2)'],
  ['Potongan Bulanan', '/admin/potongan', 'Kompensasi & Potongan (Tahap 2)'],
  ['Kasbon & Slip', '/admin/kasbon-slip', 'Slip Gaji (Tahap 2)'],
  ['Rekrutmen', '/admin/rekrutmen', 'Rekrutmen (Dinonaktifkan)'],
  ['Audit Log', '/admin/audit', 'Audit Log (Belum Tersedia di API)'],
] as const;
const mobilePages = ['/m/absen', '/m/riwayat', '/m/profil', '/m/ess', '/m/slip'];
const adminPaths = [...adminPages, ...disabledAdmin].map(([, path]) => path);

for (const role of ['SUPER_ADMIN', 'HRD'] as const) {
  test(role + ' navigates every active admin menu and its empty state', async ({ page }) => {
    await mockBackend(page, role);
    await page.goto('/admin');
    const nav = page.getByRole('navigation', { name: 'Menu Admin HRIS' });
    await expect(nav.getByRole('link')).toHaveCount(adminPages.length);
    await expect(nav.locator('[aria-disabled=true]')).toHaveCount(
      disabledAdmin.filter(([, path]) => role === 'SUPER_ADMIN' || path !== '/admin/audit').length,
    );
    for (const [label, path, testId] of adminPages) {
      await nav.getByRole('link', { name: label, exact: true }).click();
      await expect(page.getByTestId(testId)).toBeVisible();
      expect(new URL(page.url()).pathname).toBe(path);
      if (role === 'HRD') await expect(page).toHaveURL(new RegExp('region_id=' + site.id));
      if (path === '/admin/dashboard')
        await expect(page.getByText('Belum ada aktivitas absensi')).toBeVisible();
      if (path === '/admin/wilayah') {
        await page.getByTestId('admin-wilayah-tab-holidays').click();
        await expect(page.getByText(/Belum ada hari libur terdaftar/)).toBeVisible();
        await page.getByTestId('admin-wilayah-tab-positions').click();
        await expect(
          page.getByRole('heading', { name: 'Master Jabatan (Positions)' }),
        ).toBeVisible();
      }
      if (path === '/admin/karyawan') {
        await expect(page.getByText('Belum ada karyawan')).toBeVisible();
        await page.getByTestId('admin-employees-tab-shifts').click();
        await expect(page.getByText('Master Shift Kerja')).toBeVisible();
        await page.getByTestId('admin-employees-tab-verification').click();
        await expect(
          page.getByRole('heading', { name: 'Antrean Verifikasi Pendaftar' }),
        ).toBeVisible();
      }
      if (path === '/admin/rekap') {
        await expect(page.getByText('Tidak ada data absensi')).toBeVisible();
        await page.getByTestId('admin-recap-tab-monthly').click();
        await expect(page.getByText(/Tidak ada karyawan aktif untuk ditampilkan/)).toBeVisible();
      }
    }
  });

  for (const [label, path, heading] of disabledAdmin) {
    test(role + ' menu and direct access ' + path, async ({ page }) => {
      await mockBackend(page, role);
      await page.goto(path);
      const nav = page.getByRole('navigation', { name: 'Menu Admin HRIS' });
      if (role === 'HRD' && path === '/admin/audit') {
        await expect(page.getByTestId('admin-dashboard-date-input')).toBeVisible();
        await expect(nav.getByText(label)).toHaveCount(0);
        return;
      }
      await expect(nav.locator('[aria-disabled=true]').filter({ hasText: label })).toBeVisible();
      await expect(nav.getByRole('link', { name: label })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    });
  }
}

for (const [role, paths, destination, marker] of [
  [
    'guest',
    ['/', '/karir', '/karir/contoh', '/unknown', ...mobilePages, ...adminPaths],
    '/login',
    'auth-login-submit-btn',
  ],
  ['EMPLOYEE', adminPaths, '/m/absen', null],
  ['HRD', mobilePages, '/admin/dashboard', 'admin-dashboard-date-input'],
  ['SUPER_ADMIN', mobilePages, '/admin/dashboard', 'admin-dashboard-date-input'],
] as const) {
  test(role + ' redirects disallowed deep links', async ({ page }) => {
    test.setTimeout(90_000);
    await mockBackend(page, role);
    for (const path of paths) {
      await test.step(path, async () => {
        await page.goto(path);
        await expect(page).toHaveURL((url) => url.pathname === destination);
        if (marker) await expect(page.getByTestId(marker)).toBeVisible();
        else
          await expect(
            page.getByRole('navigation', { name: 'Navigasi desktop karyawan' }),
          ).toBeVisible();
      });
    }
  });
}

test('employee mobile menus, empty history, profile dialogs and disabled destinations', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 840 });
  await mockBackend(page, 'EMPLOYEE');
  await page.goto('/m');
  const nav = page.getByRole('navigation', { name: 'Navigasi utama karyawan' });
  await expect(nav.getByRole('link')).toHaveCount(3);
  await expect(nav.locator('[aria-disabled=true]')).toHaveCount(2);
  await expect(nav.getByRole('link', { name: 'Absen' })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('link', { name: 'Riwayat' }).click();
  await expect(page.getByText('Belum Ada Catatan Absensi')).toBeVisible();
  await nav.getByRole('link', { name: 'Profil' }).click();
  await expect(page.getByTestId('mobile-profil-identity')).toContainText('PLU-001');
  for (const label of ['Ubah Kata Sandi', 'Hubungi Admin Wilayah', 'Keluar dari Akun']) {
    await page.getByRole('button', { name: label }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await page.getByRole('link', { name: /Slip Gaji & Rincian/ }).click();
  await expect(page.getByRole('heading', { name: 'Slip Gaji', exact: true })).toBeVisible();
  for (const label of ['ESS', 'Slip']) {
    await expect(nav.locator('[aria-disabled=true]').filter({ hasText: label })).toBeVisible();
  }
  await page.goto('/m/ess');
  await expect(page.getByRole('heading', { name: 'Pengajuan Cuti & Sakit (ESS)' })).toBeVisible();
});

for (const state of ['clock-in', 'clock-out', 'holiday', 'off'] as const) {
  test('attendance controls for ' + state, async ({ page }) => {
    await mockBackend(page, 'EMPLOYEE');
    await page.route('**/api/v1/attendances/today', (route) =>
      ok(route, {
        ...today,
        can_clock_in: state === 'clock-in',
        can_clock_out: state === 'clock-out',
        is_holiday: state === 'holiday',
        holiday_name: state === 'holiday' ? 'Libur Kota Palu' : null,
      }),
    );
    await page.goto('/m/absen');
    if (state === 'clock-in') {
      await page.getByTestId('mobile-absen-workmode-wfh').click();
      await expect(page.getByTestId('mobile-absen-capture-btn')).toHaveText('Absen Masuk Sekarang');
    } else if (state === 'clock-out') {
      await expect(page.getByTestId('mobile-absen-capture-btn')).toHaveText(
        'Absen Pulang Sekarang',
      );
      await expect(page.getByTestId('mobile-absen-workmode-wfo')).toHaveCount(0);
    } else {
      await expect(page.getByRole('button', { name: 'Absen Belum Tersedia' })).toBeDisabled();
      await expect(
        page.getByText(
          state === 'holiday' ? /Libur Kota Palu.*tidak tersedia/ : /Tidak ada jadwal shift aktif/,
        ),
      ).toBeVisible();
    }
  });
}

test('closed registration has no submit action', async ({ page }) => {
  await mockBackend(page, 'guest');
  await page.route('**/api/v1/auth/registration-options', (route) => ok(route, { is_open: false }));
  await page.goto('/register');
  await expect(page.getByText(/pendaftaran mandiri saat ini sedang ditutup/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Kirim Pendaftaran' })).toHaveCount(0);
});

test('registration validates fields, displays a conflict and accepts a corrected submission', async ({
  page,
}) => {
  await mockBackend(page, 'guest');
  await page.route('**/api/v1/auth/registration-options', (route) =>
    ok(route, { is_open: true, satkers: [site], positions: [position] }),
  );
  const emails: string[] = [];
  await page.route('**/api/v1/auth/register', (route) => {
    const { email } = route.request().postDataJSON();
    emails.push(email);
    if (email === 'used@example.test')
      return route.fulfill({
        status: 409,
        json: { success: false, message: 'Email sudah terdaftar' },
      });
    return ok(route, null);
  });
  await page.goto('/register');
  const submit = page.getByRole('button', { name: 'Kirim Pendaftaran' });
  await submit.click();
  await expect(page.getByText(/Format email tidak valid/)).toBeVisible();
  expect(emails).toEqual([]);
  await page.getByLabel(/NIK \/ No/).fill('7271010101950001');
  await page.getByLabel(/Nama Lengkap/).fill('Pegawai Palu');
  await page.getByLabel(/Email/).fill('used@example.test');
  await page.getByLabel(/Nomor HP/).fill('081234567890');
  await page.getByLabel(/Satker \/ Lokasi/).selectOption(site.id);
  await page.getByLabel(/Jabatan/).selectOption(position.id);
  await page.getByLabel(/Kata Sandi/).fill('Demo-only-1234');
  await submit.click();
  await expect(page.getByText('Email sudah terdaftar', { exact: true })).toBeVisible();
  await page.getByLabel(/Email/).fill('new@example.test');
  await submit.click();
  await expect(page.getByRole('heading', { name: 'Pendaftaran Terkirim' })).toBeVisible();
  expect(emails).toEqual(['used@example.test', 'new@example.test']);
});

test('failed login explains the rejection and clears the password', async ({ page }) => {
  await mockBackend(page, 'guest');
  await page.route('**/api/v1/auth/login', (route) =>
    route.fulfill({
      status: 403,
      json: { success: false, message: 'Akun menunggu verifikasi HRD' },
    }),
  );
  await page.goto('/login');
  await page.getByTestId('auth-login-identifier-input').fill('pending@example.test');
  await page.getByTestId('auth-login-password-input').fill('Dummy-only-123');
  await page.getByTestId('auth-login-submit-btn').click();
  await expect(page.getByText('Akun menunggu verifikasi HRD')).toBeVisible();
  await expect(page.getByTestId('auth-login-password-input')).toHaveValue('');
  await expect(page).toHaveURL(/\/login$/);
});

test('admin account menu handles mobile mode and cancelling logout', async ({ page }) => {
  await mockBackend(page, 'SUPER_ADMIN');
  await page.goto('/admin/dashboard');
  const account = page.getByTestId('shell-admin-user-menu-btn');
  await account.click();
  await page.getByRole('menuitem', { name: 'Mode Absensi Mobile' }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard$/);
  await account.click();
  await page.getByRole('menuitem', { name: 'Keluar' }).click();
  await page.getByRole('button', { name: 'Batal' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('admin-dashboard-date-input')).toBeVisible();
});

test('profile keeps phone edit open after failure and allows retry', async ({ page }) => {
  await mockBackend(page, 'EMPLOYEE');
  const submissions: string[] = [];
  await page.route('**/api/v1/auth/me', (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    submissions.push(route.request().postDataJSON().phone);
    if (submissions.length === 1)
      return route.fulfill({
        status: 422,
        json: { success: false, message: 'Nomor telepon ditolak' },
      });
    return ok(route, null);
  });
  await page.goto('/m/profil');
  await page.getByRole('button', { name: 'Ubah', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('081234567890');
  await dialog.getByRole('button', { name: 'Simpan' }).click();
  await expect(dialog.getByText('Nomor telepon ditolak')).toBeVisible();
  await dialog.getByRole('textbox').fill('081234567891');
  await dialog.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByText('Profil diperbarui')).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(submissions).toEqual(['081234567890', '081234567891']);
});

test('dashboard reports export failure and downloads both formats after recovery', async ({
  page,
}) => {
  await mockBackend(page, 'SUPER_ADMIN');
  await page.goto('/admin/dashboard?date=2026-12-14');
  await expect(page.getByText('Belum ada aktivitas absensi')).toBeVisible();
  await page.route(
    '**/api/v1/attendances?**',
    (route) =>
      route.fulfill({
        status: 503,
        json: { success: false, message: 'Laporan sementara tidak tersedia' },
      }),
    { times: 1 },
  );
  await page.getByTestId('admin-dashboard-export-excel-btn').click();
  await expect(page.getByText('Export gagal')).toBeVisible();
  for (const [kind, extension] of [
    ['excel', 'xlsx'],
    ['pdf', 'pdf'],
  ]) {
    const pending = page.waitForEvent('download');
    await page.getByTestId('admin-dashboard-export-' + kind + '-btn').click();
    const download = await pending;
    expect(download.suggestedFilename()).toBe('kehadiran-2026-12-14.' + extension);
    expect(await download.failure()).toBeNull();
  }
});

test('creating a position validates required fields then refreshes the positions list', async ({
  page,
}) => {
  await mockBackend(page, 'SUPER_ADMIN');
  const positions: Array<{ id: string; name: string; code: string; is_active: boolean }> = [];
  await page.route('**/api/v1/positions', (route) => {
    if (route.request().method() === 'GET') return ok(route, positions);
    expect(route.request().method()).toBe('POST');
    const entry = { ...route.request().postDataJSON(), id: position.id };
    positions.push(entry);
    return ok(route, entry);
  });
  await page.goto('/admin/wilayah');
  await page.getByTestId('admin-wilayah-tab-positions').click();
  await page.getByRole('button', { name: 'Tambah Jabatan' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByText('Gagal menyimpan jabatan')).toBeVisible();
  expect(positions).toHaveLength(0);
  await dialog.getByLabel('Kode Jabatan').fill('PLU');
  await dialog.getByLabel('Nama Jabatan').fill('Pengawas Palu');
  await dialog.getByRole('button', { name: 'Simpan' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit Pengawas Palu' })).toBeVisible();
  expect(positions).toEqual([
    expect.objectContaining({ code: 'PLU', name: 'Pengawas Palu', is_active: true }),
  ]);
});

test('completed shift appears in history with lateness and correction details', async ({
  page,
}) => {
  await mockBackend(page, 'EMPLOYEE');
  const record = {
    id: '590f7151-f33f-4495-ab99-c1429449875f',
    attendance_date: '2026-12-14',
    status: 'LATE',
    late_minutes: 12,
    clock_in_at: '2026-12-14T08:12:00+08:00',
    clock_out_at: '2026-12-14T17:00:00+08:00',
    corrected_at: '2026-12-14T18:00:00+08:00',
  };
  await page.route('**/api/v1/attendances/today', (route) =>
    ok(route, {
      ...today,
      server_time: record.clock_out_at,
      attendance: record,
    }),
  );
  await page.route('**/api/v1/attendances?**', (route) => ok(route, [record]));
  await page.goto('/m/absen');
  await expect(page.getByRole('heading', { name: 'Absensi Hari Ini Selesai' })).toBeVisible();
  await expect(page.getByTestId('mobile-absen-capture-btn')).toHaveCount(0);
  await page.getByRole('link', { name: 'Riwayat', exact: true }).click();
  const row = page.getByTestId('mobile-riwayat-item');
  await expect(row).toContainText('Terlambat 12m');
  await row.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Hasil Koreksi Admin')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('registration disables submission offline and recovers when reconnected', async ({
  page,
  context,
}) => {
  await mockBackend(page, 'guest');
  await page.route('**/api/v1/auth/registration-options', (route) =>
    ok(route, { is_open: true, satkers: [site], positions: [position] }),
  );
  await page.goto('/register');
  const submit = page.getByRole('button', { name: 'Kirim Pendaftaran' });
  await expect(submit).toBeEnabled();
  await context.setOffline(true);
  await expect(submit).toBeDisabled();
  await expect(page.getByText(/Perangkat sedang offline/)).toBeVisible();
  await context.setOffline(false);
  await expect(submit).toBeEnabled();
});
