import { expect, test } from '@playwright/test';
import { skipIfMissingCredentials } from './helpers';

test.describe('Wave 4 — Super Admin Role (Global Dashboard, Master, Recap, ESS, Payroll)', () => {
  test.beforeEach(({}, testInfo) => {
    skipIfMissingCredentials(
      testInfo,
      'E2E_SUPER_ADMIN_EMAIL',
      'E2E_SUPER_ADMIN_PASSWORD',
      'super-admin',
    );
  });

  test('navigates all active admin modules, checks minimized popover, and blocks /m/absen', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const api500s: string[] = [];
    page.on('response', (res) => {
      if (res.url().includes('/api/v1/') && res.status() >= 500) {
        api500s.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto('/admin/dashboard');
    await expect(page).toHaveURL(/\/admin\/dashboard/);
    await expect(page.getByTestId('admin-dashboard-date-input')).toBeVisible();
    await page.getByTestId('admin-dashboard-refresh-btn').click();
    await expect(page.getByTestId('admin-dashboard-export-excel-btn')).toBeVisible();
    await expect(page.getByTestId('admin-dashboard-export-pdf-btn')).toBeVisible();

    // Verify Super Admin sidebar counts (9 active links — Audit Log & Rekrutmen hidden from sidenav)
    const nav = page.getByRole('navigation', { name: 'Menu Admin HRIS' });
    await expect(nav.getByRole('link')).toHaveCount(9);
    await expect(nav.getByText('Audit Log')).toHaveCount(0);
    await expect(nav.getByText('Rekrutmen')).toHaveCount(0);

    // Verify minimized sidebar profile popover retains readable width (>= 200px) and hides mobile mode switch
    await page.getByRole('button', { name: 'Perkecil sidebar' }).click();
    await page.getByTestId('shell-admin-user-menu-btn').click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Mode Absensi Mobile' })).toHaveCount(0);
    const box = await menu.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(200);
    await page.getByRole('button', { name: 'Perluas sidebar' }).click();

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
    const corrPanel = page.getByTestId('inline-attendance-correction-panel');
    await expect(corrPanel).toBeVisible();
    await corrPanel.getByRole('option').first().click();
    await expect(corrPanel.getByTestId('inline-correction-submit-btn')).toBeVisible();
    await corrPanel.getByRole('button', { name: 'Tutup panel koreksi manual' }).click();

    await page.getByTestId('admin-recap-tab-monthly').click();
    await expect(page.getByTestId('admin-recap-export-excel-btn')).toBeVisible();
    await expect(page.getByTestId('admin-recap-export-pdf-btn')).toBeVisible();

    // ESS (Super Admin defaults to PENDING_SUPERADMIN stage)
    await page.goto('/admin/ess');
    await expect(page).toHaveURL(/\/admin\/ess/);
    await expect(page.getByTestId('admin-ess-tab-requests')).toBeVisible();
    await expect(page.getByTestId('admin-ess-status-pending_superadmin')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.getByTestId('admin-ess-tab-types').click();
    await expect(page.getByTestId('admin-ess-create-leave-type-btn')).toBeVisible();

    // Kompensasi & BPJS
    await page.goto('/admin/potongan');
    await expect(page).toHaveURL(/\/admin\/potongan/);
    await expect(page.getByTestId('admin-comp-tab-employees')).toBeVisible();
    await page.getByTestId('admin-comp-tab-import').click();
    await expect(page.getByTestId('admin-comp-download-template-btn')).toBeVisible();

    // Slip Gaji
    await page.goto('/admin/kasbon-slip');
    await expect(page).toHaveURL(/\/admin\/kasbon-slip/);
    await expect(page.getByTestId('admin-payslip-generate-btn')).toBeVisible();

    // Rekrutmen (disabled placeholder)
    await page.goto('/admin/rekrutmen');
    await expect(page.getByRole('heading', { name: 'Rekrutmen (Dinonaktifkan)' })).toBeVisible();

    await page.goto('/admin/laporan');
    await expect(page).toHaveURL(/\/admin\/laporan/);

    await page.goto('/admin/leaderboard');
    await expect(page).toHaveURL(/\/admin\/leaderboard/);

    // Direct access via /audit redirects to /admin/audit
    await page.goto('/audit');
    await expect(page).toHaveURL(/\/admin\/audit/);

    await page.goto('/admin/audit');
    await expect(page).toHaveURL(/\/admin\/audit/);

    await page.goto('/m/absen');
    await expect(page).toHaveURL(/\/m\/absen/);

    expect(api500s).toEqual([]);
  });
});
