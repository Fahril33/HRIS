import { describe, expect, it } from 'vitest';
import {
  generateEmployeeCode,
  generatePositionCode,
  generateSatkerCode,
  generateShiftCode,
  validateLateFineTiers,
} from '@/features/admin-ops/codeGenerators';

describe('codeGenerators & late fine tier validation', () => {
  it('generates formatted uppercase codes for employee, satker, shift, and position', () => {
    expect(generateEmployeeCode('ST-PALU-01')).toMatch(/^[A-Z0-9]+-\d{4}$/);
    expect(generateSatkerCode('Kantor Wilayah Palu')).toMatch(/^ST-[A-Z0-9]+-\d{2}$/);
    expect(generateShiftCode('Shift Pagi', '07:00')).toMatch(/^[A-Z0-9]+-07$/);
    expect(generatePositionCode('Komandan Regu')).toMatch(/^[A-Z0-9]+-\d{2}$/);
  });

  it('validates non-overlapping late fine tiers and rejects overlaps or inverted ranges', () => {
    expect(
      validateLateFineTiers([
        { min_minutes: 1, max_minutes: 15, amount_idr: 15000 },
        { min_minutes: 16, max_minutes: 30, amount_idr: 30000 },
        { min_minutes: 31, max_minutes: 120, amount_idr: 50000 },
      ]).valid,
    ).toBe(true);

    expect(
      validateLateFineTiers([
        { min_minutes: 1, max_minutes: 20, amount_idr: 15000 },
        { min_minutes: 15, max_minutes: 30, amount_idr: 30000 },
      ]).valid,
    ).toBe(false);

    expect(
      validateLateFineTiers([{ min_minutes: 30, max_minutes: 10, amount_idr: 15000 }]).valid,
    ).toBe(false);
  });
});
