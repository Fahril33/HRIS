import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DeductionRule } from '@hris/shared';
import { calculateEmployeeDeduction, computeWorkingDaysInMonth } from '../lib/deduction-calc';
import { localDateTimeToUtcIso } from '../lib/timezone';
import { UUIDS } from './test-helpers';

const baseRule = (overrides: Partial<DeductionRule>): DeductionRule => ({
  id: '00000000-0000-4000-8000-000000000001',
  region_id: null,
  rule_name: 'Rule',
  category: 'alpha',
  calc_type: 'fixed_amount',
  amount: 0,
  min_threshold: null,
  max_threshold: null,
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  ...overrides,
});

describe('Timezone & monthly deduction calculation', () => {
  it('localDateTimeToUtcIso converts WIB, WITA, and WIT accurately', () => {
    assert.equal(
      localDateTimeToUtcIso('2026-11-30', '08:00', 'Asia/Jakarta'),
      '2026-11-30T01:00:00.000Z',
    );
    assert.equal(
      localDateTimeToUtcIso('2026-11-30', '08:00', 'Asia/Makassar'),
      '2026-11-30T00:00:00.000Z',
    );
    assert.equal(
      localDateTimeToUtcIso('2026-11-30', '08:00', 'Asia/Jayapura'),
      '2026-11-29T23:00:00.000Z',
    );
  });

  it('computeWorkingDaysInMonth excludes non-work days and national/regional holidays', () => {
    // November 2026 has 30 days: 5 Sundays (1, 8, 15, 22, 29) -> 25 Mon-Sat days.
    // Subtract 1 national holiday (2026-11-10, Tue) + 1 regional holiday for regionA (2026-11-11, Wed).
    const days = computeWorkingDaysInMonth(2026, 11, [1, 2, 3, 4, 5, 6], UUIDS.regionA, [
      { region_id: null, holiday_date: '2026-11-10' },
      { region_id: UUIDS.regionA, holiday_date: '2026-11-11' },
      { region_id: UUIDS.regionB, holiday_date: '2026-11-12' }, // ignored for regionA
    ]);
    assert.equal(days, 23);
  });

  it('calculateEmployeeDeduction applies regional overrides, percentage_daily, and tiered late rules', () => {
    const rules: DeductionRule[] = [
      // Global alpha rule (should be overridden by regionA rule)
      baseRule({
        id: '00000000-0000-4000-8000-000000000010',
        region_id: null,
        rule_name: 'Alpha Global',
        category: 'alpha',
        calc_type: 'fixed_amount',
        amount: 100_000,
      }),
      // Regional alpha override: 100% daily rate
      baseRule({
        id: '00000000-0000-4000-8000-000000000011',
        region_id: UUIDS.regionA,
        rule_name: 'Alpha Potong 1 Hari',
        category: 'alpha',
        calc_type: 'percentage_daily',
        amount: 100,
      }),
      // Tiered late rules: 1-30 min -> 1000/min, >= 31 min -> 50.000 fixed
      baseRule({
        id: '00000000-0000-4000-8000-000000000012',
        region_id: null,
        rule_name: 'Telat Ringan',
        category: 'late',
        calc_type: 'per_minute',
        amount: 1000,
        min_threshold: 1,
        max_threshold: 30,
      }),
      baseRule({
        id: '00000000-0000-4000-8000-000000000013',
        region_id: null,
        rule_name: 'Telat Berat',
        category: 'late',
        calc_type: 'fixed_amount',
        amount: 50_000,
        min_threshold: 31,
        max_threshold: null,
      }),
    ];

    const result = calculateEmployeeDeduction({
      employeeId: UUIDS.employee,
      regionId: UUIDS.regionA,
      baseSalary: 5_000_000,
      workDays: [1, 2, 3, 4, 5, 6],
      periodYear: 2026,
      periodMonth: 11,
      holidays: [], // 25 working days -> daily_rate = 200,000
      attendances: [
        { status: 'alpha', late_minutes: 0, early_leave_minutes: 0 },
        { status: 'late', late_minutes: 15, early_leave_minutes: 0 },
        { status: 'late', late_minutes: 45, early_leave_minutes: 0 },
      ],
      rules,
      generatedAt: '2026-11-30T00:00:00Z',
    });

    assert.equal(result.working_days_basis, 25);
    assert.equal(result.total_alpha, 1);
    assert.equal(result.total_late_minutes, 60);
    // 200,000 (alpha) + 15,000 (15 * 1,000) + 50,000 (telat berat) = 265,000
    assert.equal(result.total_deduction_amount, 265_000);
    assert.equal(result.breakdown_json.daily_rate, 200_000);
    assert.equal(result.breakdown_json.items.length, 3);
  });
});
