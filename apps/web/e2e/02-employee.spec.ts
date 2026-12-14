import { expect, test } from '@playwright/test';
import { skipIfMissingCredentials } from './helpers';

test.describe('Wave 2 — Employee Role (/m/absen, /m/riwayat, /m/profil)', () => {
  test.beforeEach(({}, testInfo) => {
    skipIfMissingCredentials(testInfo, 'E2E_EMPLOYEE_EMAIL', 'E2E_EMPLOYEE_PASSWORD', 'employee');
  });

  test('verifies /m/absen, /m/riwayat, /m/profil, FeatureDisabled routes, and blocks /admin/dashboard', async ({ page }) => {
    const api404s: string[] = [];
    page.on('response', (res) => {
      if (res.url().includes('/api/v1/') && res.status() === 404) {
        api404s.push(res.url());
      }
    });

    const todayResponse = page.waitForResponse((res) =>
      new URL(res.url()).pathname === '/api/v1/attendances/today' && res.ok(),
    );
    await page.goto('/m/absen');
    await expect(page).toHaveURL(/\/m\/absen/);
    const { data: today } = await (await todayResponse).json();
    if (today.can_clock_in) {
      await expect(page.getByTestId('mobile-absen-workmode-wfo')).toBeVisible();
      await page.getByTestId('mobile-absen-workmode-business_trip').click();
    } else if (today.can_clock_out) {
      await expect(page.getByRole('button', { name: 'Absen Pulang Sekarang' })).toBeVisible();
    } else if (today.attendance?.clock_out_at) {
      await expect(page.getByRole('heading', { name: 'Absensi Hari Ini Selesai' })).toBeVisible();
    } else {
      await expect(page.getByRole('button', { name: 'Absen Belum Tersedia' })).toBeDisabled();
    }

    await page.goto('/m/riwayat');
    await expect(page).toHaveURL(/\/m\/riwayat/);
    await expect(page.getByTestId('mobile-riwayat-month-prev')).toBeVisible();
    await page.getByTestId('mobile-riwayat-month-prev').click();
    await page.getByTestId('mobile-riwayat-month-next').click();

    await page.goto('/m/profil');
    await expect(page).toHaveURL(/\/m\/profil/);
    await expect(page.getByTestId('mobile-profil-identity')).toBeVisible();

    await page.goto('/m/ess');
    await expect(page).toHaveURL(/\/m\/ess/);
    await page.goto('/m/slip');
    await expect(page).toHaveURL(/\/m\/slip/);

    await page.goto('/admin/dashboard');
    await expect(page).toHaveURL(/\/m\/absen/);
    expect(api404s).toEqual([]);
  });
});
