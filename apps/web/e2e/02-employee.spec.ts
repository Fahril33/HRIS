import { expect, test } from '@playwright/test';
import { skipIfMissingCredentials } from './helpers';

test.describe('Wave 2 — Employee Role (/m/absen, /m/riwayat, /m/laporan, /m/ess, /m/slip, /m/profil)', () => {
  test.beforeEach(({}, testInfo) => {
    skipIfMissingCredentials(testInfo, 'E2E_EMPLOYEE_EMAIL', 'E2E_EMPLOYEE_PASSWORD', 'employee');
  });

  test('verifies all 6 active mobile menus, Laporan/ESS/Slip sub-flows, and blocks admin routes', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const apiErrors: string[] = [];
    page.on('response', (res) => {
      if (res.url().includes('/api/v1/') && (res.status() === 404 || res.status() >= 500)) {
        apiErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    const todayResponse = page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/api/v1/attendances/today' && res.ok(),
    );
    await page.goto('/m/absen');
    await expect(page).toHaveURL(/\/m\/absen/);

    // Verify all 6 bottom navigation items are active
    const nav = page.getByRole('navigation', { name: 'Navigasi utama karyawan' });
    await expect(nav.getByRole('link')).toHaveCount(6);
    await expect(nav.locator('[aria-disabled=true]')).toHaveCount(0);

    const { data: today } = await (await todayResponse).json();
    if (today.can_clock_in) {
      await expect(page.getByTestId('mobile-absen-workmode-wfo')).toBeVisible();
      await page.getByTestId('mobile-absen-workmode-business_trip').click();
    } else if (today.can_clock_out) {
      await expect(page.getByRole('button', { name: 'Absen Pulang Sekarang' })).toBeVisible();
    } else if (today.attendance?.clock_out_at) {
      await expect(page.getByRole('heading', { name: 'Absensi Hari Ini Selesai' })).toBeVisible();
    } else {
      const unavailableBtn = page.getByTestId('mobile-absen-capture-btn');
      await expect(unavailableBtn).toHaveAttribute('aria-disabled', 'true');
      await unavailableBtn.click({ force: true });
      await expect(page.getByTestId('mobile-absen-unavailable-modal')).toBeVisible();
      await page.keyboard.press('Escape');
    }

    // Beranda (Dashboard & Riwayat)
    await nav.getByRole('link', { name: 'Beranda' }).click();
    await expect(page).toHaveURL(/\/m\/riwayat/);
    await expect(page.getByTestId('mobile-riwayat-month-prev')).toBeVisible();
    await page.getByTestId('mobile-riwayat-month-prev').click();
    await page.getByTestId('mobile-riwayat-month-next').click();

    // Laporan Harian (read-only navigation check)
    await nav.getByRole('link', { name: 'Laporan' }).click();
    await expect(page).toHaveURL(/\/m\/laporan/);
    await expect(page.getByRole('heading', { name: 'Laporan Harian' })).toBeVisible();

    // ESS (Cuti & Sakit) — read-only inspection + client validation check without mutating DB
    await nav.getByRole('link', { name: 'ESS' }).click();
    await expect(page).toHaveURL(/\/m\/ess/);
    await expect(page.getByTestId('mobile-ess-header')).toBeVisible();
    // Policy: employees must not see leave quota counts
    await expect(page.getByTestId('mobile-ess-quota-summary')).toHaveCount(0);
    const essStatusSelect = page.getByTestId('mobile-ess-status-select');
    if (await essStatusSelect.isVisible()) {
      await essStatusSelect.selectOption('PENDING_HRD');
      await essStatusSelect.selectOption('APPROVED');
      await essStatusSelect.selectOption('ALL');
    } else {
      await page.getByTestId('mobile-ess-tab-pending_hrd').click();
      await page.getByTestId('mobile-ess-tab-approved').click();
      await page.getByTestId('mobile-ess-tab-all').click();
    }
    await page.getByTestId('mobile-ess-create-btn').click();
    await page.getByLabel('Kategori Pengajuan').selectOption('SICK');
    await page.getByLabel('Alasan / Keterangan').fill('abc');
    await page.getByTestId('mobile-ess-submit-btn').click();
    await expect(page.getByText('Alasan minimal 5 karakter')).toBeVisible();
    await page.keyboard.press('Escape');

    // Slip Gaji
    await nav.getByRole('link', { name: 'Slip' }).click();
    await expect(page).toHaveURL(/\/m\/slip/);
    await expect(page.getByRole('heading', { name: 'Slip Gaji Saya' })).toBeVisible();
    await page.getByTestId('mobile-slip-prev').click();
    await page.getByTestId('mobile-slip-next').click();

    // Profil & dialog checks + shortcut to /m/slip
    await nav.getByRole('link', { name: 'Profil' }).click();
    await expect(page).toHaveURL(/\/m\/profil/);
    await expect(page.getByTestId('mobile-profil-identity')).toBeVisible();
    for (const label of ['Ubah Kata Sandi', 'Hubungi Admin Wilayah', 'Keluar dari Akun']) {
      await page.getByRole('button', { name: label }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    await nav.getByRole('link', { name: 'Slip' }).click();
    await expect(page).toHaveURL(/\/m\/slip/);

    // RBAC blocks admin routes
    for (const adminPath of ['/admin/dashboard', '/admin/ess', '/admin/potongan', '/admin/kasbon-slip']) {
      await page.goto(adminPath);
      await expect(page).toHaveURL(/\/m\/absen/);
    }

    expect(apiErrors).toEqual([]);
  });
});
