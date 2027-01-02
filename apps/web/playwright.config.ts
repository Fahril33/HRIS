import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
// Remote BE origin (e.g. https://api.yudhanusantara.com) when explicitly running live smoke tests.
// By default, E2E runs 100% self-contained with mocked API routes (no local backend required).
const remoteApiOrigin = process.env.E2E_API_ORIGIN?.trim();
const enableLiveApiProjects =
  process.env.E2E_LIVE_API === '1' || Boolean(process.env.E2E_BASE_URL) || Boolean(remoteApiOrigin);

const liveApiProjects: NonNullable<PlaywrightTestConfig['projects']> = [
  {
    name: 'setup',
    testMatch: /.*\.setup\.ts/,
  },
  {
    name: 'e2e-employee',
    testMatch: /02-employee\.spec\.ts/,
    dependencies: ['setup'],
    use: {
      ...devices['Pixel 7'],
      storageState: 'e2e/.auth/employee.json',
      permissions: ['geolocation', 'camera'],
      geolocation: { latitude: -8.6705, longitude: 115.2126 },
      launchOptions: {
        args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
      },
    },
  },
  {
    name: 'e2e-hrd',
    testMatch: /03-hrd\.spec\.ts/,
    dependencies: ['setup'],
    use: {
      ...devices['Desktop Chrome'],
      storageState: 'e2e/.auth/hrd.json',
    },
  },
  {
    name: 'e2e-super-admin',
    testMatch: /04-super-admin\.spec\.ts/,
    dependencies: ['setup'],
    use: {
      ...devices['Desktop Chrome'],
      storageState: 'e2e/.auth/super-admin.json',
    },
  },
];

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: 'pnpm dev',
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        env: remoteApiOrigin ? { API_ORIGIN: remoteApiOrigin } : undefined,
      },
  projects: [
    {
      name: 'e2e-auth-rbac',
      testMatch: /01-auth-rbac\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'e2e-interactive',
      testMatch:
        /(05-interactive-flows|06-hr-payroll|08-admin-master-recap|09-wave1-updates)\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'e2e-auth-mobile',
      testMatch: /07-auth-mobile\.spec\.ts/,
      use: {
        ...devices['Pixel 7'],
        permissions: ['geolocation', 'camera'],
        geolocation: { latitude: -0.8904, longitude: 119.8791 },
        launchOptions: {
          args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
        },
      },
    },
    ...(enableLiveApiProjects ? liveApiProjects : []),
  ],
});
