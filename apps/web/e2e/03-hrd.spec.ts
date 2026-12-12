import { expect, test } from '@playwright/test';

test.describe('Wave 3 — HRD Role (Branch Admin Scoped)', () => {
  test.beforeEach(({}, testInfo) => {
    testInfo.skip(
      !process.env.E2E_HRD_EMAIL || !process.env.E2E_HRD_PASSWORD,
      'Set E2E_HRD_EMAIL & E2E_HRD_PASSWORD to run HRD E2E suite',
    );
  });

  test('accesses /admin/wilayah, /admin/karyawan, /admin/rekap and blocks /admin/audit & /m/absen', async ({ page }) => {
    await page.goto('/admin/wilayah');
    await expect(page).toHaveURL(/\/admin\/wilayah/);
    await page.getByTestId('admin-wilayah-tab-holidays').click();
    await page.getByTestId('admin-wilayah-tab-positions').click();

    await page.goto('/admin/karyawan');
    await expect(page).toHaveURL(/\/admin\/karyawan/);
    await page.getByTestId('admin-employees-tab-shifts').click();
    await page.getByTestId('admin-employees-tab-verification').click();

    await page.goto('/admin/rekap');
    await expect(page).toHaveURL(/\/admin\/rekap/);
    await expect(page.getByTestId('admin-recap-tab-daily')).toBeVisible();
    await page.getByTestId('admin-recap-tab-monthly').click();

    await page.goto('/admin/ess');
    await expect(page).toHaveURL(/\/admin\/ess/);

    await page.goto('/admin/audit');
    await expect(page).toHaveURL(/\/admin\/dashboard/);

    await page.goto('/m/absen');
    await expect(page).toHaveURL(/\/admin\/dashboard/);
  });
});
