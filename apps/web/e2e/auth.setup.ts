import fs from 'node:fs';
import path from 'node:path';
import { test as setup } from '@playwright/test';

const authDir = path.resolve('e2e/.auth');

function ensureEmptyState(filePath: string) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify({ cookies: [], origins: [] }, null, 2));
  }
}

async function loginAndSave(
  page: import('@playwright/test').Page,
  identifier: string | undefined,
  password: string | undefined,
  outFile: string,
  expectedPathPrefix: string,
) {
  const targetPath = path.join(authDir, outFile);
  ensureEmptyState(targetPath);

  if (!identifier || !password) {
    return;
  }

  await page.goto('/login');
  await page.getByTestId('auth-login-identifier-input').fill(identifier);
  await page.getByTestId('auth-login-password-input').fill(password);
  const [loginRes] = await Promise.all([
    page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/api/v1/auth/login' && res.request().method() === 'POST',
      { timeout: 15_000 },
    ),
    page.getByTestId('auth-login-submit-btn').click(),
  ]);
  if (!loginRes.ok()) {
    const body = await loginRes.text().catch(() => '');
    throw new Error(`Login gagal untuk ${identifier} (HTTP ${loginRes.status()}): ${body}`);
  }
  await page.waitForURL((url) => url.pathname.startsWith(expectedPathPrefix), { timeout: 15_000 });
  await page.context().storageState({ path: targetPath });
}

setup('authenticate per-role accounts', async ({ browser }) => {
  const superAdminCtx = await browser.newContext();
  const superAdminPage = await superAdminCtx.newPage();
  await loginAndSave(
    superAdminPage,
    process.env.E2E_SUPER_ADMIN_EMAIL,
    process.env.E2E_SUPER_ADMIN_PASSWORD,
    'super-admin.json',
    '/admin',
  );
  await superAdminCtx.close();

  const hrdCtx = await browser.newContext();
  const hrdPage = await hrdCtx.newPage();
  await loginAndSave(
    hrdPage,
    process.env.E2E_HRD_EMAIL,
    process.env.E2E_HRD_PASSWORD,
    'hrd.json',
    '/admin',
  );
  await hrdCtx.close();

  const empCtx = await browser.newContext();
  const empPage = await empCtx.newPage();
  await loginAndSave(
    empPage,
    process.env.E2E_EMPLOYEE_EMAIL,
    process.env.E2E_EMPLOYEE_PASSWORD,
    'employee.json',
    '/m',
  );
  await empCtx.close();
});
