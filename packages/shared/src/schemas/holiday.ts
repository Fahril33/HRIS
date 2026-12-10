import { z } from 'zod';
import { IsoDateSchema, NonEmptyTrimmed, TimestampsSchema, UuidSchema } from './common';

export const HolidaySchema = z
  .object({
    id: UuidSchema,
    /** null = national holiday (applies to all regions). */
    region_id: UuidSchema.nullable(),
    holiday_date: z.string(),
    name: z.string(),
  })
  .merge(TimestampsSchema);
export type Holiday = z.infer<typeof HolidaySchema>;

export const HolidayCreateSchema = z.object({
  region_id: UuidSchema.nullable(),
  holiday_date: IsoDateSchema,
  name: NonEmptyTrimmed(160),
});
export type HolidayCreate = z.infer<typeof HolidayCreateSchema>;

export const HolidayUpdateSchema = HolidayCreateSchema.partial();
export type HolidayUpdate = z.infer<typeof HolidayUpdateSchema>;
