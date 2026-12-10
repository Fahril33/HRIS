import { z } from 'zod';
import { REGION_TIMEZONES } from '../constants/timezones';
import { NonEmptyTrimmed, TimestampsSchema, UuidSchema } from './common';

export const WorkDaysSchema = z
  .array(z.number().int().min(1).max(7))
  .min(1, 'Minimal 1 hari kerja')
  .max(7)
  .refine((d) => new Set(d).size === d.length, 'Hari kerja tidak boleh duplikat');

export const RegionSchema = z
  .object({
    id: UuidSchema,
    code: z.string(),
    name: z.string(),
    timezone: z.enum(REGION_TIMEZONES),
    work_days: z.array(z.number().int()),
    is_active: z.boolean(),
  })
  .merge(TimestampsSchema);
export type Region = z.infer<typeof RegionSchema>;

export const RegionCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{2,16}$/, 'Kode 2–16 karakter (huruf besar, angka, - atau _)'),
  name: NonEmptyTrimmed(120),
  timezone: z.enum(REGION_TIMEZONES),
  work_days: WorkDaysSchema.default([1, 2, 3, 4, 5, 6]),
  is_active: z.boolean().default(true),
});
export type RegionCreate = z.infer<typeof RegionCreateSchema>;

export const RegionUpdateSchema = RegionCreateSchema.partial();
export type RegionUpdate = z.infer<typeof RegionUpdateSchema>;
