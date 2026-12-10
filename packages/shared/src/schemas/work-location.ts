import { z } from 'zod';
import { APP_CONSTANTS } from '../constants/app';
import {
  LatitudeSchema,
  LongitudeSchema,
  NonEmptyTrimmed,
  OptionalText,
  TimestampsSchema,
  UuidSchema,
} from './common';

export const WorkLocationSchema = z
  .object({
    id: UuidSchema,
    region_id: UuidSchema,
    name: z.string(),
    address: z.string().nullable(),
    latitude: z.coerce.number(),
    longitude: z.coerce.number(),
    radius_meters: z.number().int(),
    is_active: z.boolean(),
  })
  .merge(TimestampsSchema);
export type WorkLocation = z.infer<typeof WorkLocationSchema>;

export const WorkLocationCreateSchema = z.object({
  region_id: UuidSchema,
  name: NonEmptyTrimmed(160),
  address: OptionalText(500),
  latitude: LatitudeSchema,
  longitude: LongitudeSchema,
  radius_meters: z.coerce
    .number()
    .int()
    .min(APP_CONSTANTS.MIN_RADIUS_M, `Radius minimal ${APP_CONSTANTS.MIN_RADIUS_M} m`)
    .max(APP_CONSTANTS.MAX_RADIUS_M, `Radius maksimal ${APP_CONSTANTS.MAX_RADIUS_M} m`)
    .default(APP_CONSTANTS.DEFAULT_RADIUS_M),
  is_active: z.boolean().default(true),
});
export type WorkLocationCreate = z.infer<typeof WorkLocationCreateSchema>;

export const WorkLocationUpdateSchema = WorkLocationCreateSchema.partial();
export type WorkLocationUpdate = z.infer<typeof WorkLocationUpdateSchema>;
