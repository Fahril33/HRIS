import { expect, test } from '@playwright/test';
import { skipIfMissingCredentials } from './helpers';

test.describe('Wave 4 — Super Admin Role (Global Dashboard, Master & Recap)', () => {
  test.beforeEach(({}, testInfo) => {
    skipIfMissingCredentials(
      testInfo,
      'E2E_SUPER_ADMIN_EMAIL',
      'E2E_SUPER_ADMIN_PASSWORD',
      'super-admin',
    );
  });
  test('navigates Dashboard, Wilayah, Karyawan, Recap (Daily & Monthly + Modal), and blocks /m/absen', async ({ page }) => {
    await page.goto('/admin/dashboard');
    await expect(page).toHaveURL(/\/admin\/dashboard/);
    await expect(page.getByTestId('admin-dashboard-date-input')).toBeVisible();
    await page.getByTestId('admin-dashboard-refresh-btn').click();
    await expect(page.getByTestId('admin-dashboard-export-excel-btn')).toBeVisible();
    await expect(page.getByTestId('admin-dashboard-export-pdf-btn')).toBeVisible();

    await page.goto('/admin/wilayah');
    await expect(page).toHaveURL(/\/admin\/wilayah/);
    await page.getByTestId('admin-wilayah-tab-holidays').click();
    await page.getByTestId('admin-wilayah-tab-positions').click();
    await page.getByTestId('admin-wilayah-tab-geofencing').click();

    await page.goto('/admin/karyawan');
    await expect(page).toHaveURL(/\/admin\/karyawan/);
    await page.getByTestId('admin-employees-tab-shifts').click();
    await page.getByTestId('admin-employees-tab-verification').click();
    await page.getByTestId('admin-employees-tab-list').click();

    await page.goto('/admin/rekap');
    await expect(page).toHaveURL(/\/admin\/rekap/);
    await expect(page.getByTestId('admin-recap-tab-daily')).toBeVisible();
    await page.getByTestId('admin-recap-correction-btn').click();
    await expect(page.getByTestId('modal-correction-submit-btn')).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByTestId('admin-recap-tab-monthly').click();
    await expect(page.getByTestId('admin-recap-export-excel-btn')).toBeVisible();
    await expect(page.getByTestId('admin-recap-export-pdf-btn')).toBeVisible();

    await page.goto('/admin/audit');
    await expect(page).toHaveURL(/\/admin\/audit/);

    await page.goto('/m/absen');
    await expect(page).toHaveURL(/\/admin\/dashboard/);
  });
});
