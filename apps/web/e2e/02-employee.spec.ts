import { expect, test } from '@playwright/test';

test.describe('Wave 2 — Employee Role (/m/absen, /m/riwayat, /m/profil)', () => {
  test.beforeEach(({}, testInfo) => {
    testInfo.skip(
      !process.env.E2E_EMPLOYEE_EMAIL || !process.env.E2E_EMPLOYEE_PASSWORD,
      'Set E2E_EMPLOYEE_EMAIL & E2E_EMPLOYEE_PASSWORD to run employee E2E suite',
    );
  });

  test('verifies /m/absen, /m/riwayat, /m/profil, FeatureDisabled routes, and blocks /admin/dashboard', async ({ page }) => {
    const api404s: string[] = [];
    page.on('response', (res) => {
      if (res.url().includes('/api/v1/') && res.status() === 404) {
        api404s.push(res.url());
      }
    });

    await page.goto('/m/absen');
    await expect(page).toHaveURL(/\/m\/absen/);
    await expect(page.getByTestId('mobile-absen-workmode-wfo')).toBeVisible();
    await page.getByTestId('mobile-absen-workmode-business_trip').click();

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
