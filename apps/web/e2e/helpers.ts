import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TestInfo } from '@playwright/test';

const FIXTURES_DIR = fileURLToPath(new URL('./fixtures', import.meta.url));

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

/**
 * Returns a real, parseable `.xlsx` buffer matching the Compensation bulk import template.
 */
export async function createValidCompensationXlsxBuffer(): Promise<Buffer> {
  return readFileSync(path.join(FIXTURES_DIR, 'valid-compensation.xlsx'));
}

/**
 * Returns a real, parseable `.xlsx` buffer matching the Employee bulk import template.
 */
export async function createValidEmployeeXlsxBuffer(): Promise<Buffer> {
  return readFileSync(path.join(FIXTURES_DIR, 'valid-employees.xlsx'));
}
