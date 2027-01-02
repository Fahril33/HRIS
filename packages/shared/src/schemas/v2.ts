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
  /** Nullable on the last tier to represent an open-ended upper bound (>= min_minutes). */
  max_minutes: z.coerce.number().int().min(1).nullable(),
  amount_idr: z.coerce.number().int().min(0),
});
export type LateFineTier = z.infer<typeof LateFineTierSchema>;

export const SatkerConfigSchema = z.object({
  require_selfie: z.boolean().default(true),
  allow_wfh: z.boolean().default(false),
  /** ISO weekdays (1=Senin .. 7=Minggu). Empty/null means all days when allow_wfh is true. */
  wfh_allowed_days: z.array(z.coerce.number().int().min(1).max(7)).nullable().optional(),
  allow_business_trip: z.boolean().default(true),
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
  bank_account_number: z.string().trim().max(40).nullable().optional(),
  bank_name: z.string().trim().max(100).nullable().optional(),
  bank_account_name: z.string().trim().max(120).nullable().optional(),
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
  /** Wave 7C: Marks a paid rest/post-duty shift (e.g. Security Lepas Shift) counted as present. */
  is_lepas_shift: z.boolean().optional(),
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
  is_paid_off: z.boolean().optional(),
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

/** Leave Quota & Requests (V2) */
export const LeaveQuotaItemSchema = z.object({
  leave_type_id: UuidSchema,
  code: z.string(),
  name: z.string(),
  annual_quota: z.number().int().min(0),
  used_days: z.number().int().min(0),
  pending_days: z.number().int().min(0),
  remaining_days: z.number().int().min(0),
});
export type LeaveQuotaItem = z.infer<typeof LeaveQuotaItemSchema>;

export const LeaveRequestItemSchema = z.object({
  id: UuidSchema,
  request_number: z.string(),
  user_id: UuidSchema,
  employee_name: z.string(),
  employee_code: z.string().nullable().optional(),
  satker_id: UuidSchema,
  satker_name: z.string(),
  category: z.enum(LEAVE_CATEGORIES),
  leave_type_id: UuidSchema.nullable().optional(),
  leave_type_name: z.string().nullable().optional(),
  start_date: IsoDateSchema,
  end_date: IsoDateSchema,
  total_days: z.number().int().min(1),
  reason: z.string(),
  attachment_url: z.string().nullable().optional(),
  can_complete_attachment_today: z.boolean().optional(),
  status: z.enum(APPROVAL_STATUSES),
  hrd_reviewed_by: UuidSchema.nullable().optional(),
  hrd_reviewed_at: TimestampSchema.nullable().optional(),
  hrd_note: z.string().nullable().optional(),
  superadmin_reviewed_by: UuidSchema.nullable().optional(),
  superadmin_reviewed_at: TimestampSchema.nullable().optional(),
  superadmin_note: z.string().nullable().optional(),
  letter_number: z.string().nullable().optional(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type LeaveRequestItem = z.infer<typeof LeaveRequestItemSchema>;

export const LeaveRequestFormSchema = z
  .object({
    category: z.enum(LEAVE_CATEGORIES),
    leave_type_id: z.string().optional().default(''),
    start_date: IsoDateSchema,
    end_date: IsoDateSchema,
    reason: z.string().trim().min(5, 'Alasan minimal 5 karakter').max(500, 'Alasan maksimal 500 karakter'),
  })
  .superRefine((v, ctx) => {
    if (v.end_date < v.start_date) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['end_date'], message: 'Tanggal akhir harus >= tanggal mulai' });
    }
    if (v.category === 'LEAVE' && !v.leave_type_id) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['leave_type_id'], message: 'Jenis cuti wajib dipilih untuk pengajuan cuti.' });
    }
  });
export type LeaveRequestForm = z.infer<typeof LeaveRequestFormSchema>;

export const ReviewLeaveRequestSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT']),
  note: z.string().trim().max(500, 'Catatan maksimal 500 karakter').optional(),
});
export type ReviewLeaveRequest = z.infer<typeof ReviewLeaveRequestSchema>;

export const RevokeLeaveRequestSchema = z.object({
  reason: z.string().trim().min(5, 'Alasan pembatalan persetujuan minimal 5 karakter').max(500, 'Alasan maksimal 500 karakter'),
});
export type RevokeLeaveRequest = z.infer<typeof RevokeLeaveRequestSchema>;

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

export const CompensationImportRowErrorSchema = z.object({
  row: z.number().int().min(1),
  identifier: z.string().nullable().optional(),
  message: z.string(),
});
export type CompensationImportRowError = z.infer<typeof CompensationImportRowErrorSchema>;

export const CompensationImportResultSchema = z.object({
  total_rows: z.number().int().min(0),
  success_count: z.number().int().min(0),
  failed_count: z.number().int().min(0),
  errors: z.array(CompensationImportRowErrorSchema),
});
export type CompensationImportResult = z.infer<typeof CompensationImportResultSchema>;

/** Payslips */
export const GeneratePayslipsRequestSchema = z.object({
  period_year: z.coerce.number().int().min(2020).max(2100),
  period_month: z.coerce.number().int().min(1).max(12),
  satker_id: UuidSchema.optional(),
  user_id: UuidSchema.optional(),
});
export type GeneratePayslipsRequest = z.infer<typeof GeneratePayslipsRequestSchema>;

export const GeneratePayslipsResultSchema = z.object({
  generated_count: z.number().int().min(0),
  skipped_published_count: z.number().int().min(0),
  missing_compensation_count: z.number().int().min(0),
  missing_compensation_user_ids: z.array(UuidSchema),
});
export type GeneratePayslipsResult = z.infer<typeof GeneratePayslipsResultSchema>;

export const UpdatePayslipRequestSchema = z.object({
  other_deductions_idr: z.coerce.number().int().min(0).optional(),
  late_deduction_idr: z.coerce.number().int().min(0).optional(),
  absent_deduction_idr: z.coerce.number().int().min(0).optional(),
  override_reason: z.string().trim().max(500).optional(),
  breakdown_detail: z.record(z.string(), z.unknown()).optional(),
});
export type UpdatePayslipRequest = z.infer<typeof UpdatePayslipRequestSchema>;

export const PublishPayslipsRequestSchema = z.object({
  period_year: z.coerce.number().int().min(2020).max(2100).optional(),
  period_month: z.coerce.number().int().min(1).max(12).optional(),
  satker_id: UuidSchema.optional(),
  payslip_ids: z.array(UuidSchema).optional(),
});
export type PublishPayslipsRequest = z.infer<typeof PublishPayslipsRequestSchema>;

export const PublishPayslipsResultSchema = z.object({
  published_count: z.number().int().min(0),
});
export type PublishPayslipsResult = z.infer<typeof PublishPayslipsResultSchema>;
export const PayslipSchema = z.object({
  id: UuidSchema,
  user_id: UuidSchema,
  employee_name: z.string(),
  employee_code: z.string().nullable().optional(),
  bank_account_number: z.string().nullable().optional(),
  bank_name: z.string().nullable().optional(),
  bank_account_name: z.string().nullable().optional(),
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
  signer_name: z.string().nullable().optional(),
  signer_title: z.string().nullable().optional(),
  signature_url: z.string().nullable().optional(),
  signer_signature_url: z.string().nullable().optional(),
  is_published: z.boolean(),
  generated_at: TimestampSchema,
});
export type Payslip = z.infer<typeof PayslipSchema>;

/** Global Payslip Digital Signature (Wave 7B) */
export const PayslipSignatureSettingSchema = z.object({
  signer_name: z.string().trim().max(120).default(''),
  signer_title: z.string().trim().max(120).default(''),
  signature_url: z.string().nullable().optional(),
  updated_at: TimestampSchema.nullable().optional(),
});
export type PayslipSignatureSetting = z.infer<typeof PayslipSignatureSettingSchema>;

/** Admin Backup Status (Wave 7 Infra) */
export const BackupStatusItemSchema = z.object({
  id: z.string(),
  backup_type: z.enum(['DATABASE', 'MEDIA', 'FULL']),
  status: z.enum(['SUCCESS', 'RUNNING', 'FAILED']),
  size_bytes: z.number().int().min(0).optional(),
  checksum: z.string().nullable().optional(),
  storage_location: z.string().nullable().optional(),
  created_at: TimestampSchema,
});
export type BackupStatusItem = z.infer<typeof BackupStatusItemSchema>;

/** Convenience re-exported enum schemas */
export const V2UserRoleSchema = z.enum(V2_USER_ROLES);
export const AccountStatusSchema = z.enum(ACCOUNT_STATUSES);
export const WorkModeSchema = z.enum(WORK_MODES);
export const V2AttendanceStatusSchema = z.enum(V2_ATTENDANCE_STATUSES);
export const LeaveCategorySchema = z.enum(LEAVE_CATEGORIES);
export const ApprovalStatusSchema = z.enum(APPROVAL_STATUSES);
