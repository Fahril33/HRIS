import type {
  Attendance,
  DeductionBreakdown,
  DeductionBreakdownItem,
  DeductionCategory,
  DeductionRule,
  Holiday,
} from '@hris/shared';
import { getDaysInMonth, getIsoWeekday } from './timezone';

export interface EmployeeDeductionInput {
  employeeId: string;
  regionId: string;
  baseSalary: number | null;
  workDays: readonly number[];
  periodYear: number;
  periodMonth: number;
  holidays: readonly Pick<Holiday, 'region_id' | 'holiday_date'>[];
  attendances: readonly Pick<Attendance, 'status' | 'late_minutes' | 'early_leave_minutes'>[];
  rules: readonly DeductionRule[];
  generatedAt?: string;
}

export interface ComputedMonthlyDeduction {
  working_days_basis: number;
  total_alpha: number;
  total_late_minutes: number;
  total_early_leave_minutes: number;
  total_no_clock_out: number;
  total_unpaid_leave: number;
  total_deduction_amount: number;
  breakdown_json: DeductionBreakdown;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Count scheduled working days in a month for a region, excluding national & regional holidays. */
export function computeWorkingDaysInMonth(
  year: number,
  month: number,
  workDays: readonly number[],
  regionId: string,
  holidays: readonly Pick<Holiday, 'region_id' | 'holiday_date'>[],
): number {
  const workDaySet = new Set(workDays);
  const holidayDates = new Set(
    holidays
      .filter((h) => h.region_id === null || h.region_id === regionId)
      .map((h) => h.holiday_date),
  );

  let count = 0;
  for (const date of getDaysInMonth(year, month)) {
    if (workDaySet.has(getIsoWeekday(date)) && !holidayDates.has(date)) {
      count += 1;
    }
  }
  return count;
}

/**
 * Pick active rules for a category: region overrides take precedence over global rules
 * if any active region-specific rule exists for that category.
 */
function resolveCategoryRules(
  rules: readonly DeductionRule[],
  regionId: string,
  category: DeductionCategory,
): DeductionRule[] {
  const active = rules.filter((r) => r.is_active && r.category === category);
  const regional = active.filter((r) => r.region_id === regionId);
  return regional.length > 0 ? regional : active.filter((r) => r.region_id === null);
}

function computeRuleAmount(
  rule: DeductionRule,
  occurrences: number,
  minutes: number,
  dailyRate: number,
): number {
  switch (rule.calc_type) {
    case 'fixed_amount':
      return roundMoney(occurrences * rule.amount);
    case 'per_minute':
      return roundMoney(minutes * rule.amount);
    case 'percentage_daily':
      return roundMoney(occurrences * dailyRate * (rule.amount / 100));
  }
}

function matchesThreshold(rule: DeductionRule, minutes: number): boolean {
  if (rule.min_threshold != null && minutes < rule.min_threshold) return false;
  if (rule.max_threshold != null && minutes > rule.max_threshold) return false;
  return true;
}

/** Calculate monthly deduction totals and breakdown JSON for one employee. */
export function calculateEmployeeDeduction(input: EmployeeDeductionInput): ComputedMonthlyDeduction {
  const workingDaysBasis = computeWorkingDaysInMonth(
    input.periodYear,
    input.periodMonth,
    input.workDays,
    input.regionId,
    input.holidays,
  );

  const baseSalary = input.baseSalary ?? 0;
  const dailyRate = workingDaysBasis > 0 && baseSalary > 0 ? roundMoney(baseSalary / workingDaysBasis) : 0;

  let totalAlpha = 0;
  let totalLateMinutes = 0;
  let totalEarlyLeaveMinutes = 0;
  let totalNoClockOut = 0;
  let totalUnpaidLeave = 0;

  const lateMinuteEntries: number[] = [];
  const earlyMinuteEntries: number[] = [];

  for (const att of input.attendances) {
    if (att.status === 'alpha') totalAlpha += 1;
    if (att.status === 'no_clock_out') totalNoClockOut += 1;
    if (att.status === 'unpaid_leave') totalUnpaidLeave += 1;

    if (att.late_minutes > 0) {
      totalLateMinutes += att.late_minutes;
      lateMinuteEntries.push(att.late_minutes);
    }
    if (att.early_leave_minutes > 0) {
      totalEarlyLeaveMinutes += att.early_leave_minutes;
      earlyMinuteEntries.push(att.early_leave_minutes);
    }
  }

  const items: DeductionBreakdownItem[] = [];

  const countCategories: Array<{ category: DeductionCategory; occurrences: number }> = [
    { category: 'alpha', occurrences: totalAlpha },
    { category: 'no_clock_out', occurrences: totalNoClockOut },
    { category: 'unpaid_leave', occurrences: totalUnpaidLeave },
  ];

  for (const { category, occurrences } of countCategories) {
    if (occurrences <= 0) continue;
    const catRules = resolveCategoryRules(input.rules, input.regionId, category);
    const primaryRule = catRules[0];
    if (!primaryRule) continue;

    const amount = computeRuleAmount(primaryRule, occurrences, 0, dailyRate);
    items.push({
      category,
      rule_id: primaryRule.id,
      rule_name: primaryRule.rule_name,
      calc_type: primaryRule.calc_type,
      occurrences,
      minutes: 0,
      amount,
    });
  }

  const minuteCategories: Array<{ category: 'late' | 'early_leave'; entries: number[] }> = [
    { category: 'late', entries: lateMinuteEntries },
    { category: 'early_leave', entries: earlyMinuteEntries },
  ];

  for (const { category, entries } of minuteCategories) {
    if (entries.length === 0) continue;
    const catRules = resolveCategoryRules(input.rules, input.regionId, category);
    if (catRules.length === 0) continue;

    // Group occurrences by the first matching rule (supports tiered late/early thresholds).
    const grouped = new Map<string, { rule: DeductionRule; occurrences: number; minutes: number }>();
    for (const mins of entries) {
      const matched = catRules.find((r) => matchesThreshold(r, mins));
      if (!matched) continue;
      const prev = grouped.get(matched.id);
      if (prev) {
        prev.occurrences += 1;
        prev.minutes += mins;
      } else {
        grouped.set(matched.id, { rule: matched, occurrences: 1, minutes: mins });
      }
    }

    for (const { rule, occurrences, minutes } of grouped.values()) {
      const amount = computeRuleAmount(rule, occurrences, minutes, dailyRate);
      items.push({
        category,
        rule_id: rule.id,
        rule_name: rule.rule_name,
        calc_type: rule.calc_type,
        occurrences,
        minutes,
        amount,
      });
    }
  }

  const totalDeductionAmount = roundMoney(items.reduce((sum, item) => sum + item.amount, 0));

  return {
    working_days_basis: workingDaysBasis,
    total_alpha: totalAlpha,
    total_late_minutes: totalLateMinutes,
    total_early_leave_minutes: totalEarlyLeaveMinutes,
    total_no_clock_out: totalNoClockOut,
    total_unpaid_leave: totalUnpaidLeave,
    total_deduction_amount: totalDeductionAmount,
    breakdown_json: {
      daily_rate: dailyRate,
      items,
      generated_at: input.generatedAt ?? new Date().toISOString(),
    },
  };
}
