import { z } from 'zod';
import { ATTENDANCE_STATUSES } from '../constants/statuses';
import { APP_CONSTANTS } from '../constants/app';
import {
  IsoDateSchema,
  LatitudeSchema,
  LongitudeSchema,
  TimeSchema,
  TimestampsSchema,
  UuidSchema,
} from './common';

export const AttendanceSchema = z
  .object({
    id: UuidSchema,
    employee_id: UuidSchema,
    region_id: UuidSchema,
    work_location_id: UuidSchema.nullable(),
    shift_id: UuidSchema.nullable(),
    attendance_date: z.string(),
    clock_in_at: z.string().nullable(),
    clock_in_lat: z.coerce.number().nullable(),
    clock_in_lng: z.coerce.number().nullable(),
    clock_in_accuracy_m: z.coerce.number().nullable(),
    clock_in_distance_m: z.coerce.number().nullable(),
    clock_in_photo_path: z.string().nullable(),
    clock_out_at: z.string().nullable(),
    clock_out_lat: z.coerce.number().nullable(),
    clock_out_lng: z.coerce.number().nullable(),
    clock_out_accuracy_m: z.coerce.number().nullable(),
    clock_out_distance_m: z.coerce.number().nullable(),
    clock_out_photo_path: z.string().nullable(),
    late_minutes: z.number().int(),
    early_leave_minutes: z.number().int(),
    status: z.enum(ATTENDANCE_STATUSES),
    is_outside_radius: z.boolean(),
    needs_review: z.boolean().optional(),
    risk_flags: z.array(z.string()).optional(),
    notes: z.string().nullable(),
    ess_request_id: UuidSchema.nullable(),
    corrected_by: UuidSchema.nullable(),
    corrected_at: z.string().nullable(),
  })
  .merge(TimestampsSchema);
export type Attendance = z.infer<typeof AttendanceSchema>;

const ClockBaseSchema = z.object({
  lat: LatitudeSchema,
  lng: LongitudeSchema,
  accuracy_m: z.coerce
    .number()
    .min(0)
    .max(APP_CONSTANTS.MAX_GPS_ACCURACY_M, 'Akurasi GPS terlalu rendah'),
  photo_path: z.string().min(1, 'Foto selfie wajib'),
  notes: z.string().trim().max(255, 'Catatan maksimal 255 karakter').optional(),
});

/** Client-side payload; `is_outside_radius` & `is_flexible_location` are computed client-side for UX. */
export const ClockPayloadSchema = ClockBaseSchema.extend({
  is_outside_radius: z.boolean().default(false),
  is_flexible_location: z.boolean().default(false),
}).superRefine((v, ctx) => {
  if (v.is_outside_radius && !v.is_flexible_location) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['lat'], message: 'Anda berada di luar radius titik penempatan' });
  }
  if (v.is_outside_radius && v.is_flexible_location && !v.notes) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['notes'], message: 'Catatan wajib diisi saat absen di luar radius' });
  }
});
export const ClockInPayloadSchema = ClockPayloadSchema;
export const ClockOutPayloadSchema = ClockPayloadSchema;
export type ClockPayload = z.infer<typeof ClockPayloadSchema>;

/** Params for RPC `submit_clock_in` / `submit_clock_out`. */
export const ClockRpcParamsSchema = z.object({
  p_lat: z.number(),
  p_lng: z.number(),
  p_accuracy_m: z.number(),
  p_photo_path: z.string(),
  p_notes: z.string().nullable(),
});
export type ClockRpcParams = z.infer<typeof ClockRpcParamsSchema>;

export const ClockRpcResultSchema = z.object({
  attendance_id: UuidSchema,
  attendance_date: z.string(),
  server_time: z.string(),
  local_time: z.string(),
  timezone: z.string(),
  status: z.enum(ATTENDANCE_STATUSES),
  late_minutes: z.number().int(),
  early_leave_minutes: z.number().int(),
  distance_m: z.coerce.number(),
  is_outside_radius: z.boolean(),
});
export type ClockRpcResult = z.infer<typeof ClockRpcResultSchema>;

export const ServerTimeSchema = z.object({
  server_time: z.string(),
  local_time: z.string(),
  local_date: z.string(),
  timezone: z.string(),
});
export type ServerTime = z.infer<typeof ServerTimeSchema>;

/** Manual correction by admin; note is mandatory and audited. */
export const AttendanceCorrectionSchema = z
  .object({
    attendance_id: UuidSchema.optional(),
    employee_id: UuidSchema,
    attendance_date: IsoDateSchema,
    clock_in_time: TimeSchema.nullable().optional(),
    clock_out_time: TimeSchema.nullable().optional(),
    clock_out_next_day: z.boolean().default(false),
    status: z.enum(ATTENDANCE_STATUSES),
    notes: z.string().trim().min(5, 'Catatan koreksi minimal 5 karakter').max(500),
  });
export type AttendanceCorrection = z.infer<typeof AttendanceCorrectionSchema>;

export const AttendanceListQuerySchema = z.object({
  region_id: UuidSchema.optional(),
  work_location_id: UuidSchema.optional(),
  employee_id: UuidSchema.optional(),
  date_from: IsoDateSchema.optional(),
  date_to: IsoDateSchema.optional(),
  status: z.enum(ATTENDANCE_STATUSES).optional(),
});
export type AttendanceListQuery = z.infer<typeof AttendanceListQuerySchema>;

export const DashboardKpiSchema = z.object({
  total_employees: z.number().int(),
  present: z.number().int(),
  late: z.number().int(),
  alpha: z.number().int(),
  on_leave: z.number().int(),
  not_yet_clocked_in: z.number().int(),
  outside_radius: z.number().int(),
});
export type DashboardKpi = z.infer<typeof DashboardKpiSchema>;
