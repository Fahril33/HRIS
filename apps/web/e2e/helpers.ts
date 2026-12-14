import type { TestInfo } from '@playwright/test';

/**
 * Skips the current test when the required role credentials are not provided
 * via environment variables.
 */
export function skipIfMissingCredentials(
  testInfo: TestInfo,
  emailEnv: string,
  passwordEnv: string,
  roleLabel: string,
): void {
  testInfo.skip(
    !process.env[emailEnv] || !process.env[passwordEnv],
    `Set ${emailEnv} & ${passwordEnv} to run ${roleLabel} E2E suite`,
  );
}
