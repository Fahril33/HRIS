import { z } from 'zod';
import { DEDUCTION_CALC_TYPES, DEDUCTION_CATEGORIES, DEDUCTION_STATUSES } from '../constants/statuses';
import { MoneySchema, NonEmptyTrimmed, PeriodSchema, TimestampsSchema, UuidSchema } from './common';

export const DeductionRuleSchema = z
  .object({
    id: UuidSchema,
    /** null = global rule; non-null = region override. */
    region_id: UuidSchema.nullable(),
    rule_name: z.string(),
    category: z.enum(DEDUCTION_CATEGORIES),
    calc_type: z.enum(DEDUCTION_CALC_TYPES),
    amount: z.coerce.number(),
    min_threshold: z.number().int().nullable(),
    max_threshold: z.number().int().nullable(),
    is_active: z.boolean(),
  })
  .merge(TimestampsSchema);
export type DeductionRule = z.infer<typeof DeductionRuleSchema>;

const DeductionRuleBaseSchema = z.object({
  region_id: UuidSchema.nullable(),
  rule_name: NonEmptyTrimmed(120),
  category: z.enum(DEDUCTION_CATEGORIES),
  calc_type: z.enum(DEDUCTION_CALC_TYPES),
  amount: MoneySchema,
  /** For tiered `late`: minutes lower bound (inclusive). */
  min_threshold: z.coerce.number().int().min(0).nullable().optional(),
  /** For tiered `late`: minutes upper bound (inclusive). null = unbounded. */
  max_threshold: z.coerce.number().int().min(0).nullable().optional(),
  is_active: z.boolean().default(true),
});

const ruleRefine = (v: Partial<z.infer<typeof DeductionRuleBaseSchema>>, ctx: z.RefinementCtx) => {
  if (v.min_threshold != null && v.max_threshold != null && v.max_threshold < v.min_threshold) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['max_threshold'], message: 'Batas atas harus >= batas bawah' });
  }
  if (v.calc_type === 'percentage_daily' && v.amount != null && v.amount > 100) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['amount'], message: 'Persentase maksimal 100' });
  }
};

export const DeductionRuleCreateSchema = DeductionRuleBaseSchema.superRefine(ruleRefine);
export type DeductionRuleCreate = z.infer<typeof DeductionRuleCreateSchema>;
export const DeductionRuleUpdateSchema = DeductionRuleBaseSchema.partial().superRefine(ruleRefine);
export type DeductionRuleUpdate = z.infer<typeof DeductionRuleUpdateSchema>;

export const DeductionBreakdownItemSchema = z.object({
  category: z.enum(DEDUCTION_CATEGORIES),
  rule_id: UuidSchema.nullable(),
  rule_name: z.string(),
  calc_type: z.enum(DEDUCTION_CALC_TYPES),
  occurrences: z.number().int(),
  minutes: z.number().int(),
  amount: z.number(),
});
export type DeductionBreakdownItem = z.infer<typeof DeductionBreakdownItemSchema>;

export const DeductionBreakdownSchema = z.object({
  daily_rate: z.number(),
  items: z.array(DeductionBreakdownItemSchema),
  generated_at: z.string(),
});
export type DeductionBreakdown = z.infer<typeof DeductionBreakdownSchema>;

export const MonthlyDeductionSchema = z
  .object({
    id: UuidSchema,
    employee_id: UuidSchema,
    region_id: UuidSchema,
    period_month: z.number().int(),
    period_year: z.number().int(),
    working_days_basis: z.number().int(),
    total_alpha: z.number().int(),
    total_late_minutes: z.number().int(),
    total_early_leave_minutes: z.number().int(),
    total_no_clock_out: z.number().int(),
    total_unpaid_leave: z.number().int(),
    total_deduction_amount: z.coerce.number(),
    breakdown_json: DeductionBreakdownSchema.or(z.record(z.unknown())),
    manual_adjustment: z.coerce.number(),
    adjustment_note: z.string().nullable(),
    status: z.enum(DEDUCTION_STATUSES),
    finalized_by: UuidSchema.nullable(),
    finalized_at: z.string().nullable(),
  })
  .merge(TimestampsSchema);
export type MonthlyDeduction = z.infer<typeof MonthlyDeductionSchema>;

export const GenerateDeductionsSchema = PeriodSchema.extend({
  region_id: UuidSchema.optional(),
});
export type GenerateDeductions = z.infer<typeof GenerateDeductionsSchema>;

export const DeductionAdjustmentSchema = z
  .object({
    /** Positive adds to deduction, negative reduces it. */
    manual_adjustment: z.coerce.number().min(-99_999_999).max(99_999_999),
    adjustment_note: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.manual_adjustment === 0 || (v.adjustment_note && v.adjustment_note.length >= 5), {
    message: 'Catatan penyesuaian minimal 5 karakter',
    path: ['adjustment_note'],
  });
export type DeductionAdjustment = z.infer<typeof DeductionAdjustmentSchema>;

export const FinalizeDeductionsSchema = PeriodSchema.extend({
  region_id: UuidSchema.optional(),
});
export type FinalizeDeductions = z.infer<typeof FinalizeDeductionsSchema>;
