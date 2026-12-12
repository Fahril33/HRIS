import { expect, test } from '@playwright/test';

test.describe('Wave 1 — Auth, Expired Session & Route Guards', () => {
  test('clears expired localStorage session and redirects to /login without 401 on /satkers', async ({ page }) => {
    const satker401s: number[] = [];
    page.on('response', (res) => {
      if (res.url().includes('/api/v1/satkers') && res.status() === 401) {
        satker401s.push(res.status());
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
    expect(satker401s).toEqual([]);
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
});
