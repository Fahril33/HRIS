import { z } from 'zod';
import { IsoDateSchema, UuidSchema } from './common';

export const AuditLogSchema = z.object({
  id: z.coerce.number().int(),
  actor_id: UuidSchema.nullable(),
  region_id: UuidSchema.nullable(),
  action: z.string(),
  table_name: z.string(),
  record_id: z.string().nullable(),
  old_data: z.record(z.unknown()).nullable(),
  new_data: z.record(z.unknown()).nullable(),
  created_at: z.string(),
});
export type AuditLog = z.infer<typeof AuditLogSchema>;

export const AuditLogQuerySchema = z.object({
  region_id: UuidSchema.optional(),
  actor_id: UuidSchema.optional(),
  table_name: z.string().max(64).optional(),
  action: z.string().max(32).optional(),
  date_from: IsoDateSchema.optional(),
  date_to: IsoDateSchema.optional(),
});
export type AuditLogQuery = z.infer<typeof AuditLogQuerySchema>;
