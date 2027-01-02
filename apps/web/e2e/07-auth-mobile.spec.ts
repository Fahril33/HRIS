
import { expect, test, type Page, type Route } from '@playwright/test';

const SATKER_ID = 'bc771738-fa97-4c8d-b945-cf708d84a071';
const POS_ID = '67cc7476-0edf-4640-b7e1-759dc81d685d';
const EMP_ID = '6236421f-461d-47b0-a11b-72781705accb';
const SHIFT_PAGI_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const SHIFT_SIANG_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';

const satker = {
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

const shiftPagi = {
  id: SHIFT_PAGI_ID,
  code: 'PAGI',
  name: 'Shift Pagi',
  start_time: '08:00:00',
  end_time: '17:00:00',
};

const shiftSiang = {
  id: SHIFT_SIANG_ID,
  code: 'SIANG',
  name: 'Shift Siang',
  start_time: '13:00:00',
  end_time: '21:00:00',
};

function makeEmployee(phone = '081234567890') {
  return {
    id: EMP_ID,
    nik: '7271010101950001',
    employee_code: 'PLU-001',
    full_name: 'Budi Santoso',
    email: 'budi@company.test',
    phone,
    role: 'EMPLOYEE',
    account_status: 'ACTIVE',
    satker,
    position,
    default_shift: shiftPagi,
  };
}

function jsonOk(route: Route, data: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify({ success: true, data }),
  });
}

// 1x1 transparent PNG data URI for signed selfie mocks
const SAMPLE_PNG_DATA_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

async function mockAuthSession(page: Page, initialPhone = '081234567890') {
  let currentPhone = initialPhone;
  await page.route('**/api/v1/auth/refresh', (route) =>
    jsonOk(route, { expires_at: Math.floor(Date.now() / 1000) + 900 }),
  );
  await page.route('**/api/v1/auth/me', async (route) => {
    const method = route.request().method();
    if (method === 'GET') {
      return jsonOk(route, makeEmployee(currentPhone));
    }
    if (method === 'PATCH') {
      const body = route.request().postDataJSON() as { phone?: string | null };
      currentPhone = body.phone ?? '';
      return jsonOk(route, makeEmployee(currentPhone));
    }
    return route.fallback();
  });

  await page.route('**/api/v1/healthz', (route) => jsonOk(route, { status: 'ok' }));
  return { getPhone: () => currentPhone };
}

test.describe('Wave 7 — Auth & Mobile Interactive Flows', () => {
  test('Login forgot-password modal and Register form validation & submission', async ({ page }) => {
    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }),
      }),
    );
    await page.route('**/api/v1/healthz', (route) => jsonOk(route, { status: 'ok' }));
    await page.route('**/api/v1/auth/registration-options', (route) =>
      jsonOk(route, {
        is_open: true,
        ends_at: null,
        satkers: [{ id: SATKER_ID, code: satker.code, name: satker.name }],
        positions: [position],
      }),
    );

    let registerPayload: Record<string, unknown> | null = null;
    await page.route('**/api/v1/auth/register', async (route) => {
      registerPayload = route.request().postDataJSON() as Record<string, unknown>;
      return jsonOk(route, { id: '99999999-9999-4999-8999-999999999999', account_status: 'PENDING' }, 201);
    });

    await page.goto('/login');
    await page.getByRole('button', { name: /Lupa kata sandi/ }).click();
    const helpDialog = page.getByRole('dialog', { name: 'Bantuan Akses & Reset Kata Sandi' });
    await expect(helpDialog).toBeVisible();
    await helpDialog.getByRole('button', { name: 'Mengerti' }).click();
    await expect(helpDialog).toHaveCount(0);

    await page.getByRole('link', { name: 'Daftar Akun Baru' }).click();
    await expect(page).toHaveURL(/\/register/);

    // Client validation on empty submit
    await page.getByRole('button', { name: 'Kirim Pendaftaran' }).click();
    await expect(page.locator('form').getByText('NIK wajib diisi (8–30 karakter tanpa spasi).')).toBeVisible();

    // Blur validation on invalid email
    await page.getByLabel('Email').fill('bukan-email');
    await page.getByLabel('Email').blur();
    await expect(page.getByText('Format email tidak valid (contoh: nama@email.com).')).toBeVisible();

    // Fill valid registration form and submit
    await page.getByLabel('NIK / No. KTP').fill('7271010101980009');
    await page.getByLabel('Nama Lengkap').fill('Ahmad Fauzi');
    await page.getByLabel('Email').fill('ahmad.fauzi@company.test');
    await page.getByLabel('Nomor HP').fill('081234560001');
    await page.getByLabel('Satker / Lokasi Penempatan').selectOption(SATKER_ID);
    await page.getByLabel('Jabatan').selectOption(POS_ID);
    await page.getByLabel(/^Kata Sandi/).fill('Password123!');
    await page.getByLabel(/^Konfirmasi Kata Sandi/).fill('Password123!');
    await page.getByRole('button', { name: 'Kirim Pendaftaran' }).click();

    await expect(page.getByRole('button', { name: 'Kembali ke Halaman Login' })).toBeVisible();
    expect(registerPayload).toEqual({
      nik: '7271010101980009',
      full_name: 'Ahmad Fauzi',
      email: 'ahmad.fauzi@company.test',
      phone: '081234560001',
      password: 'Password123!',
      satker_id: SATKER_ID,
      position_id: POS_ID,
    });

    await page.getByRole('button', { name: 'Kembali ke Halaman Login' }).click();
    await expect(page).toHaveURL(/\/login/);
  });

  test('Mobile /m/absen captures selfie with fake camera + GPS and submits clock-in', async ({
    page,
  }) => {
    await mockAuthSession(page);

    let clockedIn = false;
    let clockInRequestHeaders: Record<string, string> = {};
    let clockInBodyText = '';

    await page.route('**/api/v1/attendances/today', (route) =>
      jsonOk(route, {
        server_time: '2026-12-19T08:05:00+08:00',
        satker,
        active_shift: shiftPagi,
        available_shifts: [shiftPagi, shiftSiang],
        is_location_locked: false,
        is_shift_locked: false,
        is_holiday: false,
        holiday_name: null,
        attendance: clockedIn
          ? {
              id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
              user_id: EMP_ID,
              attendance_date: '2026-12-19',
              clock_in_at: '2026-12-19T00:05:00Z',
              clock_out_at: null,
              status: 'PRESENT',
              late_minutes: 0,
              fine_amount_idr: 0,
              is_outside_radius: false,
              work_mode: 'WFO',
            }
          : null,
        can_clock_in: !clockedIn,
        can_clock_out: clockedIn,
      }),
    );

    await page.route('**/api/v1/attendances/clock-in', async (route) => {
      clockedIn = true;
      clockInRequestHeaders = route.request().headers();
      clockInBodyText = route.request().postData() ?? '';
      return jsonOk(
        route,
        {
          id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
          status: 'PRESENT',
          clock_in_at: '2026-12-19T00:05:00Z',
        },
        201,
      );
    });

    await page.goto('/m/absen');
    await expect(page.getByTestId('mobile-absen-shift-select')).toBeVisible();
    await page.getByTestId('mobile-absen-shift-select').selectOption(SHIFT_SIANG_ID);

    // Camera is manual-open on /m/absen
    await page.getByRole('button', { name: 'Buka Kamera' }).click();

    const captureBtn = page.getByTestId('mobile-absen-capture-btn');
    await expect(captureBtn).toBeEnabled({ timeout: 10_000 });
    await captureBtn.click();

    const confirmBtn = page.getByTestId('mobile-absen-confirm-btn');
    await expect(confirmBtn).toBeVisible();
    await confirmBtn.click();

    await expect(page.getByText('Absen Masuk Berhasil')).toBeVisible();
    expect(clockInRequestHeaders['content-type']).toContain('multipart/form-data');
    expect(clockInBodyText).toContain('name="shift_id"');
    expect(clockInBodyText).toContain(SHIFT_SIANG_ID);
    expect(clockInBodyText).toContain('name="work_mode"');
    expect(clockInBodyText).toContain('name="selfie"');
  });

  test('Mobile /m/absen daily history section opens attendance detail modal and loads signed selfie', async ({ page }) => {
    await mockAuthSession(page);

    await page.route('**/api/v1/attendances/today', (route) =>
      jsonOk(route, {
        server_time: '2026-12-18T10:00:00Z',
        satker,
        active_shift: shiftPagi,
        available_shifts: [shiftPagi],
        is_location_locked: true,
        is_shift_locked: true,
        is_holiday: false,
        holiday_name: null,
        attendance: null,
        can_clock_in: true,
        can_clock_out: false,
      }),
    );

    await page.route('**/api/v1/attendances?*', (route) =>
      jsonOk(route, [
        {
          id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
          user_id: EMP_ID,
          attendance_date: '2026-12-18',
          clock_in_at: '2026-12-18T00:15:00Z',
          clock_out_at: '2026-12-18T09:05:00Z',
          status: 'LATE',
          late_minutes: 15,
          fine_amount_idr: 25_000,
          is_outside_radius: true,
          clock_in_distance_m: 185,
          clock_in_photo_path: SAMPLE_PNG_DATA_URI,
          clock_out_photo_path: SAMPLE_PNG_DATA_URI,
          notes: 'Macet di jalan poros',
          corrected_at: '2026-12-18T10:00:00Z',
          shift: shiftPagi,
          work_location: { id: SATKER_ID, name: satker.name },
        },
      ]),
    );

    await page.goto('/m/absen');
    const item = page.getByTestId('mobile-riwayat-item').first();
    await expect(item).toBeVisible();
    await item.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Terlambat 15m')).toBeVisible();
    await expect(dialog.getByText('Hasil Koreksi Admin')).toBeVisible();
    await expect(dialog.getByText('Di Luar Radius')).toBeVisible();
    await expect(dialog.getByText('Macet di jalan poros')).toBeVisible();
    await expect(dialog.getByAltText('Selfie absen masuk')).toHaveAttribute('src', SAMPLE_PNG_DATA_URI);
    await expect(dialog.getByAltText('Selfie absen pulang')).toHaveAttribute('src', SAMPLE_PNG_DATA_URI);
  });

  test('Mobile /m/profil submits phone update, password change, and logout', async ({ page }) => {
    const session = await mockAuthSession(page, '081234567890');

    let passwordPayload: Record<string, unknown> | null = null;
    await page.route('**/api/v1/auth/change-password', async (route) => {
      passwordPayload = route.request().postDataJSON() as Record<string, unknown>;
      return jsonOk(route, { updated: true });
    });

    let logoutCalled = false;
    await page.route('**/api/v1/auth/logout', (route) => {
      logoutCalled = true;
      return jsonOk(route, { logged_out: true });
    });
    await page.route('**/api/v1/auth/registration-options', (route) =>
      jsonOk(route, { is_open: false, satkers: [], positions: [] }),
    );

    await page.goto('/m/profil');
    await expect(page.getByTestId('mobile-profil-identity')).toBeVisible();

    // 1. Update phone number
    await page.getByRole('button', { name: 'Ubah', exact: true }).click();
    const phoneDialog = page.getByRole('dialog', { name: 'Ubah Kontak & Rekening Bank' });
    await expect(phoneDialog).toBeVisible();
    await phoneDialog.getByLabel('Nomor Telepon / WhatsApp').fill('081299998888');
    await phoneDialog.getByRole('button', { name: 'Simpan' }).click();
    await expect(page.getByText('Profil diperbarui')).toBeVisible();
    expect(session.getPhone()).toBe('081299998888');

    // 2. Change password (mismatch guard -> valid submit -> auto logout to /login)
    await page.getByRole('button', { name: 'Ubah Kata Sandi' }).click();
    const pwDialog = page.getByRole('dialog', { name: 'Ubah Kata Sandi' });
    await expect(pwDialog).toBeVisible();
    await pwDialog.getByPlaceholder('Masukkan kata sandi saat ini').fill('SandiLama123!');
    await pwDialog.getByPlaceholder('Minimal 8 karakter').fill('SandiBaru123!');
    await pwDialog.getByPlaceholder('Ulangi kata sandi baru').fill('TidakCocok123!');
    await pwDialog.getByRole('button', { name: 'Simpan Sandi' }).click();
    await expect(pwDialog.getByText(/tidak cocok|sama/i)).toBeVisible();

    await pwDialog.getByPlaceholder('Ulangi kata sandi baru').fill('SandiBaru123!');
    await pwDialog.getByRole('button', { name: 'Simpan Sandi' }).click();
    await expect(page).toHaveURL(/\/login/);
    expect(passwordPayload).toEqual({
      current_password: 'SandiLama123!',
      new_password: 'SandiBaru123!',
    });
    expect(logoutCalled).toBe(true);
  });
});
