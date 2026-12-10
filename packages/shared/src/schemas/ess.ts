import { z } from 'zod';
import { ESS_STATUSES, ESS_TYPES } from '../constants/statuses';
import { calcOvertimeHours } from '../utils/date';
import { IsoDateSchema, TimeSchema, TimestampsSchema, UuidSchema } from './common';

export const EssRequestSchema = z
  .object({
    id: UuidSchema,
    employee_id: UuidSchema,
    region_id: UuidSchema,
    type: z.enum(ESS_TYPES),
    start_date: z.string(),
    end_date: z.string(),
    start_time: z.string().nullable(),
    end_time: z.string().nullable(),
    total_days: z.number().int().nullable(),
    total_hours: z.coerce.number().nullable(),
    reason: z.string(),
    attachment_path: z.string().nullable(),
    status: z.enum(ESS_STATUSES),
    reviewed_by: UuidSchema.nullable(),
    reviewed_at: z.string().nullable(),
    review_notes: z.string().nullable(),
  })
  .merge(TimestampsSchema);
export type EssRequest = z.infer<typeof EssRequestSchema>;

export const EssRequestCreateSchema = z
  .object({
    type: z.enum(ESS_TYPES),
    start_date: IsoDateSchema,
    end_date: IsoDateSchema,
    start_time: TimeSchema.nullable().optional(),
    end_time: TimeSchema.nullable().optional(),
    reason: z.string().trim().min(5, 'Alasan minimal 5 karakter').max(1000),
    attachment_path: z.string().max(500).nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.end_date < v.start_date) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['end_date'], message: 'Tanggal akhir harus >= tanggal mulai' });
    }
    if (v.type === 'overtime') {
      if (!v.start_time || !v.end_time) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['start_time'], message: 'Jam mulai & selesai lembur wajib diisi' });
      } else if (calcOvertimeHours(v.start_time, v.end_time) > 12) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['end_time'], message: 'Lembur maksimal 12 jam per pengajuan' });
      }
      if (v.start_date !== v.end_date) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['end_date'], message: 'Lembur diajukan per tanggal' });
      }
    }
  })
  .transform((v) => ({
    ...v,
    total_hours:
      v.type === 'overtime' && v.start_time && v.end_time ? calcOvertimeHours(v.start_time, v.end_time) : null,
  }));
export type EssRequestCreateInput = z.input<typeof EssRequestCreateSchema>;
export type EssRequestCreate = z.output<typeof EssRequestCreateSchema>;

export const EssReviewSchema = z
  .object({
    status: z.enum(['approved', 'rejected']),
    review_notes: z.string().trim().max(1000).optional(),
  })
  .refine((v) => v.status === 'approved' || (v.review_notes && v.review_notes.length >= 5), {
    message: 'Catatan penolakan minimal 5 karakter',
    path: ['review_notes'],
  });
export type EssReview = z.infer<typeof EssReviewSchema>;

export const EssListQuerySchema = z.object({
  region_id: UuidSchema.optional(),
  employee_id: UuidSchema.optional(),
  type: z.enum(ESS_TYPES).optional(),
  status: z.enum(ESS_STATUSES).optional(),
  date_from: IsoDateSchema.optional(),
  date_to: IsoDateSchema.optional(),
});
export type EssListQuery = z.infer<typeof EssListQuerySchema>;

export const LeaveBalanceSchema = z.object({
  year: z.number().int(),
  quota: z.number().int(),
  used: z.number().int(),
  pending: z.number().int(),
  remaining: z.number().int(),
});
export type LeaveBalance = z.infer<typeof LeaveBalanceSchema>;
