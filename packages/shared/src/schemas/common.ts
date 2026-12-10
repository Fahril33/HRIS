import { z } from 'zod';
import { ISO_DATE_REGEX, TIME_REGEX } from '../utils/date';
import { APP_CONSTANTS } from '../constants/app';

export const UuidSchema = z.string().uuid();
export const IsoDateSchema = z.string().regex(ISO_DATE_REGEX, 'Format tanggal harus YYYY-MM-DD');
export const TimeSchema = z.string().regex(TIME_REGEX, 'Format jam harus HH:mm');
export const TimestampSchema = z.string().datetime({ offset: true });
export const MoneySchema = z.coerce.number().min(0).max(9_999_999_999.99);
export const LatitudeSchema = z.coerce.number().min(-90).max(90);
export const LongitudeSchema = z.coerce.number().min(-180).max(180);
export const NonEmptyTrimmed = (max = 255) => z.string().trim().min(1, 'Wajib diisi').max(max);
export const OptionalText = (max = 2000) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

export const PhoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9\s-]{8,20}$/, 'Nomor telepon tidak valid');

export const TimestampsSchema = z.object({
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce
    .number()
    .int()
    .min(1)
    .max(APP_CONSTANTS.MAX_PAGE_SIZE)
    .default(APP_CONSTANTS.DEFAULT_PAGE_SIZE),
  search: z.string().trim().max(100).optional(),
  sort_by: z.string().max(64).optional(),
  sort_dir: z.enum(['asc', 'desc']).default('asc'),
});
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export const DateRangeQuerySchema = z
  .object({
    date_from: IsoDateSchema,
    date_to: IsoDateSchema,
  })
  .refine((v) => v.date_to >= v.date_from, {
    message: 'Tanggal akhir harus >= tanggal awal',
    path: ['date_to'],
  });

export const PeriodSchema = z.object({
  period_month: z.coerce.number().int().min(1).max(12),
  period_year: z.coerce.number().int().min(2020).max(2100),
});
export type Period = z.infer<typeof PeriodSchema>;

export const ApiErrorSchema = z.object({
  success: z.literal(false),
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const PaginationMetaSchema = z.object({
  page: z.number().int(),
  page_size: z.number().int(),
  total: z.number().int(),
  total_pages: z.number().int(),
});
export type PaginationMeta = z.infer<typeof PaginationMetaSchema>;

export const apiSuccessSchema = <T extends z.ZodTypeAny>(data: T) =>
  z.object({
    success: z.literal(true),
    data,
    meta: PaginationMetaSchema.optional(),
  });

/** Request metadata carried with tasks (locale/timezone localisation at the worker level). */
export const RequestMetaSchema = z.object({
  locale: z.string().default('id-ID'),
  timezone: z.string().default('Asia/Jakarta'),
  language: z.string().default('id'),
});
export type RequestMeta = z.infer<typeof RequestMetaSchema>;
