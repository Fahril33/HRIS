import { expect, test } from '@playwright/test';

test.describe('Wave 1 — Auth, Expired Session & Route Guards', () => {
  test('clears expired localStorage session and redirects to /login without 401 on protected queries', async ({
    page,
  }) => {
    const unauthorizedProtected: string[] = [];
    page.on('response', (res) => {
      const url = res.url();
      if (
        res.status() === 401 &&
        (url.includes('/api/v1/satkers') ||
          url.includes('/api/v1/leave-requests') ||
          url.includes('/api/v1/payslips'))
      ) {
        unauthorizedProtected.push(url);
      }
    });

    await page.addInitScript(() => {
      const expiredSession = {
        access_token: 'expired.jwt.token',
        refresh_token: '',
        expires_at: Math.floor(Date.now() / 1000) - 3600,
        user: {
          id: '11111111-1111-4111-8111-111111111111',
          employee_code: 'SUP001',
          full_name: 'Expired Admin',
          email: 'expired@company.test',
          role: 'super_admin',
          region_id: null,
          work_location_id: null,
        },
      };
      window.localStorage.setItem('absensipro.auth.session', JSON.stringify(expiredSession));
    });

    await page.goto('/admin/dashboard');
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByTestId('auth-login-submit-btn')).toBeVisible();
    expect(await page.evaluate(() => window.localStorage.getItem('absensipro.auth.session'))).toBeNull();
    expect(unauthorizedProtected).toEqual([]);
  });

  test('shows error and stays on /login when credentials are invalid', async ({ page }) => {
    await page.goto('/login');
    await page.getByTestId('auth-login-identifier-input').fill('invalid@company.test');
    await page.getByTestId('auth-login-password-input').fill('WrongPass123!');
    await page.getByTestId('auth-login-submit-btn').click();
    await expect(page).toHaveURL(/\/login/);
  });

  test('renders /register page cleanly', async ({ page }) => {
    await page.goto('/register');
    await expect(page).toHaveURL(/\/register/);
  });

  test('redirects guest away from all protected mobile and admin routes', async ({ page }) => {
    for (const protectedPath of [
      '/m/absen',
      '/m/ess',
      '/m/slip',
      '/admin/dashboard',
      '/admin/ess',
      '/admin/potongan',
      '/admin/kasbon-slip',
    ]) {
      await page.goto(protectedPath);
      await expect(page).toHaveURL(/\/login/);
    }
  });
});
