import { z } from 'zod';
import { V2_USER_ROLES } from '../constants/roles';
import {
  ACCOUNT_STATUSES,
  APPROVAL_STATUSES,
  INDONESIA_TIMEZONES,
  LEAVE_CATEGORIES,
  V2_ATTENDANCE_STATUSES,
  WORK_MODES,
} from '../constants/statuses';
import { IsoDateSchema, LatitudeSchema, LongitudeSchema, NonEmptyTrimmed, TimestampSchema, UuidSchema } from './common';

const HmsTimeSchema = z.string().regex(/^\d{2}:\d{2}:\d{2}$/, 'Format jam harus HH:mm:ss');

/** OpenAPI v2 PaginationMeta */
export const V2PaginationMetaSchema = z.object({
  page: z.number().int(),
  limit: z.number().int(),
  total: z.number().int(),
});
export type V2PaginationMeta = z.infer<typeof V2PaginationMetaSchema>;

/** OpenAPI v2 ErrorResponse */
export const V2ApiErrorSchema = z.object({
  success: z.literal(false),
  message: z.string(),
  error_code: z.string(),
  errors: z.record(z.string(), z.string()).optional(),
});
export type V2ApiError = z.infer<typeof V2ApiErrorSchema>;

export const v2ApiSuccessSchema = <T extends z.ZodTypeAny>(data: T) =>
  z.object({
    success: z.literal(true),
    message: z.string().optional(),
    data,
    meta: V2PaginationMetaSchema.optional(),
  });

/** Satker & Contract Config */
export const LateFineTierSchema = z.object({
  min_minutes: z.coerce.number().int().min(1),
  max_minutes: z.coerce.number().int().min(1),
  amount_idr: z.coerce.number().int().min(0),
});
export type LateFineTier = z.infer<typeof LateFineTierSchema>;

export const SatkerConfigSchema = z.object({
  require_selfie: z.boolean().default(true),
  allow_wfh: z.boolean().default(false),
  allow_early_clock_out: z.boolean().default(false),
  default_late_tolerance_minutes: z.coerce.number().int().min(0).max(120).default(5),
  cutoff_day: z.coerce.number().int().min(1).max(31).default(31),
  late_fine_tiers: z.array(LateFineTierSchema).default([]),
});
export type SatkerConfig = z.infer<typeof SatkerConfigSchema>;

export const SatkerRequestSchema = z.object({
  code: NonEmptyTrimmed(20),
  name: NonEmptyTrimmed(120),
  address: NonEmptyTrimmed(500),
  timezone: z.enum(INDONESIA_TIMEZONES),
  latitude: LatitudeSchema,
  longitude: LongitudeSchema,
  radius_meters: z.coerce.number().int().min(10).max(5000),
  config: SatkerConfigSchema.optional(),
  is_active: z.boolean().default(true),
});
export type SatkerRequest = z.infer<typeof SatkerRequestSchema>;

export const SatkerSchema = SatkerRequestSchema.extend({
  id: UuidSchema,
  config: SatkerConfigSchema,
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type Satker = z.infer<typeof SatkerSchema>;

/** Positions */
export const PositionRequestSchema = z.object({
  code: NonEmptyTrimmed(20),
  name: NonEmptyTrimmed(80),
  description: z.string().trim().max(500).nullable().optional(),
  is_active: z.boolean().default(true),
});
export type PositionRequest = z.infer<typeof PositionRequestSchema>;

export const PositionSchema = PositionRequestSchema.extend({
  id: UuidSchema,
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type Position = z.infer<typeof PositionSchema>;

/** Controlled Registration */
export const RegistrationWindowSchema = z.object({
  is_open: z.boolean(),
  ends_at: TimestampSchema.nullable().optional(),
  require_hrd_approval: z.boolean().default(true),
});
export type RegistrationWindow = z.infer<typeof RegistrationWindowSchema>;

export const RegisterRequestSchema = z.object({
  nik: z.string().trim().min(8).max(30),
  full_name: NonEmptyTrimmed(120),
  email: z.string().trim().email(),
  phone: NonEmptyTrimmed(25),
  password: z.string().min(8),
  satker_id: UuidSchema,
  position_id: UuidSchema,
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

/** Employee Verification */
export const EmployeeVerifyRequestSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT']),
  employee_code: z.string().trim().max(30).nullable().optional(),
  satker_id: UuidSchema.nullable().optional(),
  position_id: UuidSchema.nullable().optional(),
  default_shift_id: UuidSchema.nullable().optional(),
  is_location_locked: z.boolean().default(true),
  is_shift_locked: z.boolean().default(true),
  join_date: IsoDateSchema.nullable().optional(),
});
export type EmployeeVerifyRequest = z.infer<typeof EmployeeVerifyRequestSchema>;

/** Shifts & Weekly Schedules */
export const V2ShiftRequestSchema = z.object({
  satker_id: UuidSchema.nullable().optional(),
  code: NonEmptyTrimmed(20),
  name: NonEmptyTrimmed(100),
  check_in_start: HmsTimeSchema,
  start_time: HmsTimeSchema,
  check_in_end: HmsTimeSchema,
  break_start: HmsTimeSchema.nullable().optional(),
  break_end: HmsTimeSchema.nullable().optional(),
  end_time: HmsTimeSchema,
  work_minutes_target: z.coerce.number().int().min(60).max(1440),
  late_tolerance_minutes: z.coerce.number().int().min(0).max(120).default(0),
  is_cross_day: z.boolean().default(false),
  is_active: z.boolean().default(true),
});
export type V2ShiftRequest = z.infer<typeof V2ShiftRequestSchema>;

export const V2ShiftSchema = V2ShiftRequestSchema.extend({
  id: UuidSchema,
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type V2Shift = z.infer<typeof V2ShiftSchema>;

export const WeeklyScheduleItemSchema = z.object({
  day_of_week: z.coerce.number().int().min(1).max(7),
  shift_id: UuidSchema.nullable().optional(),
});
export type WeeklyScheduleItem = z.infer<typeof WeeklyScheduleItemSchema>;

export const WeeklyScheduleRequestSchema = z.object({
  schedules: z.array(WeeklyScheduleItemSchema).min(1).max(7),
});
export type WeeklyScheduleRequest = z.infer<typeof WeeklyScheduleRequestSchema>;

/** Leave Types */
export const LeaveTypeRequestSchema = z.object({
  code: NonEmptyTrimmed(20),
  name: NonEmptyTrimmed(80),
  default_annual_quota: z.coerce.number().int().min(0).max(365),
  is_paid: z.boolean().default(true),
  requires_superadmin: z.boolean().default(true),
  is_active: z.boolean().default(true),
});
export type LeaveTypeRequest = z.infer<typeof LeaveTypeRequestSchema>;

export const LeaveTypeSchema = LeaveTypeRequestSchema.extend({
  id: UuidSchema,
  created_at: TimestampSchema,
});
export type LeaveType = z.infer<typeof LeaveTypeSchema>;

/** Employee Compensation */
export const UpsertCompensationRequestSchema = z.object({
  base_salary_idr: z.coerce.number().int().min(0),
  fixed_allowance_idr: z.coerce.number().int().min(0),
  bpjs_kesehatan_employee_idr: z.coerce.number().int().min(0),
  bpjs_kesehatan_company_idr: z.coerce.number().int().min(0),
  bpjs_tk_employee_idr: z.coerce.number().int().min(0),
  bpjs_tk_company_idr: z.coerce.number().int().min(0),
  effective_from: IsoDateSchema,
});
export type UpsertCompensationRequest = z.infer<typeof UpsertCompensationRequestSchema>;

export const EmployeeCompensationSchema = UpsertCompensationRequestSchema.extend({
  user_id: UuidSchema,
  updated_at: TimestampSchema,
});
export type EmployeeCompensation = z.infer<typeof EmployeeCompensationSchema>;

/** Payslips */
export const PayslipSchema = z.object({
  id: UuidSchema,
  user_id: UuidSchema,
  employee_name: z.string(),
  employee_code: z.string().nullable().optional(),
  position_name: z.string().nullable().optional(),
  satker_id: UuidSchema,
  satker_name: z.string(),
  period_year: z.number().int(),
  period_month: z.number().int().min(1).max(12),
  period_start_date: IsoDateSchema,
  period_end_date: IsoDateSchema,
  total_present_days: z.number().int(),
  total_late_count: z.number().int(),
  total_leave_days: z.number().int(),
  total_sick_days: z.number().int(),
  total_absent_days: z.number().int(),
  base_salary_idr: z.number().int(),
  allowance_idr: z.number().int(),
  late_deduction_idr: z.number().int(),
  absent_deduction_idr: z.number().int(),
  bpjs_kesehatan_employee_idr: z.number().int(),
  bpjs_tk_employee_idr: z.number().int(),
  other_deductions_idr: z.number().int(),
  net_salary_idr: z.number().int(),
  breakdown_detail: z.record(z.string(), z.unknown()).optional(),
  is_published: z.boolean(),
  generated_at: TimestampSchema,
});
export type Payslip = z.infer<typeof PayslipSchema>;

/** Convenience re-exported enum schemas */
export const V2UserRoleSchema = z.enum(V2_USER_ROLES);
export const AccountStatusSchema = z.enum(ACCOUNT_STATUSES);
export const WorkModeSchema = z.enum(WORK_MODES);
export const V2AttendanceStatusSchema = z.enum(V2_ATTENDANCE_STATUSES);
export const LeaveCategorySchema = z.enum(LEAVE_CATEGORIES);
export const ApprovalStatusSchema = z.enum(APPROVAL_STATUSES);
