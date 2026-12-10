import { z } from 'zod';
import { timeToMinutes } from '../utils/date';
import { IsoDateSchema, NonEmptyTrimmed, TimeSchema, TimestampsSchema, UuidSchema } from './common';

export const ShiftSchema = z
  .object({
    id: UuidSchema,
    region_id: UuidSchema,
    name: z.string(),
    start_time: z.string(),
    end_time: z.string(),
    late_tolerance_minutes: z.number().int(),
    is_overnight: z.boolean(),
    is_active: z.boolean(),
  })
  .merge(TimestampsSchema);
export type Shift = z.infer<typeof ShiftSchema>;

const ShiftBaseSchema = z.object({
  region_id: UuidSchema,
  name: NonEmptyTrimmed(80),
  start_time: TimeSchema,
  end_time: TimeSchema,
  late_tolerance_minutes: z.coerce.number().int().min(0).max(240).default(15),
  is_overnight: z.boolean().default(false),
  is_active: z.boolean().default(true),
});

export const ShiftCreateSchema = ShiftBaseSchema.superRefine((v, ctx) => {
  const start = timeToMinutes(v.start_time);
  const end = timeToMinutes(v.end_time);
  if (start === end) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['end_time'], message: 'Jam selesai tidak boleh sama dengan jam mulai' });
  }
  if (!v.is_overnight && end < start) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['is_overnight'],
      message: 'Jam selesai < jam mulai: aktifkan opsi shift lintas hari',
    });
  }
  if (v.is_overnight && end > start) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['is_overnight'],
      message: 'Shift lintas hari harus memiliki jam selesai < jam mulai',
    });
  }
});
export type ShiftCreate = z.infer<typeof ShiftCreateSchema>;

export const ShiftUpdateSchema = ShiftBaseSchema.partial();
export type ShiftUpdate = z.infer<typeof ShiftUpdateSchema>;

export const EmployeeShiftSchema = z
  .object({
    id: UuidSchema,
    employee_id: UuidSchema,
    shift_id: UuidSchema.nullable(),
    effective_date: z.string().nullable(),
    specific_date: z.string().nullable(),
    is_off_day: z.boolean(),
  })
  .merge(TimestampsSchema);
export type EmployeeShift = z.infer<typeof EmployeeShiftSchema>;

/** Default assignment from effective_date onwards. */
export const EmployeeShiftDefaultSchema = z.object({
  employee_id: UuidSchema,
  shift_id: UuidSchema,
  effective_date: IsoDateSchema,
});
export type EmployeeShiftDefault = z.infer<typeof EmployeeShiftDefaultSchema>;

/** Daily override (different shift or off day for one date). */
export const EmployeeShiftOverrideSchema = z
  .object({
    employee_id: UuidSchema,
    specific_date: IsoDateSchema,
    shift_id: UuidSchema.nullable(),
    is_off_day: z.boolean().default(false),
  })
  .refine((v) => v.is_off_day || v.shift_id !== null, {
    message: 'Pilih shift atau tandai sebagai hari off',
    path: ['shift_id'],
  });
export type EmployeeShiftOverride = z.infer<typeof EmployeeShiftOverrideSchema>;

export const BulkShiftAssignmentSchema = z.object({
  employee_ids: z.array(UuidSchema).min(1).max(1000),
  shift_id: UuidSchema,
  effective_date: IsoDateSchema,
});
export type BulkShiftAssignment = z.infer<typeof BulkShiftAssignmentSchema>;
