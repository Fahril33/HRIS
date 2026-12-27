import { z } from 'zod';
import { USER_ROLES } from '../constants/roles';
import { APP_CONSTANTS } from '../constants/app';
import { NIK_REGEX, normalizeNik } from '../utils/nik';
import {
  IsoDateSchema,
  MoneySchema,
  NonEmptyTrimmed,
  OptionalText,
  PhoneSchema,
  TimestampsSchema,
  UuidSchema,
} from './common';

export const EmployeeCodeSchema = z
  .string()
  .trim()
  .regex(NIK_REGEX, 'NIK 3–32 karakter (huruf, angka, titik, strip, garis bawah)')
  .transform(normalizeNik);

export const UserProfileSchema = z
  .object({
    id: UuidSchema,
    employee_code: z.string(),
    full_name: z.string(),
    email: z.string().nullable(),
    auth_email: z.string(),
    phone: z.string().nullable(),
    avatar_url: z.string().nullable().optional(),
    role: z.enum(USER_ROLES),
    region_id: UuidSchema.nullable(),
    work_location_id: UuidSchema.nullable(),
    position: z.string().nullable(),
    base_salary: z.coerce.number().nullable(),
    annual_leave_quota: z.number().int(),
    is_flexible_location: z.boolean(),
    contract_start: z.string().nullable(),
    contract_end: z.string().nullable(),
    is_active: z.boolean(),
  })
  .merge(TimestampsSchema);
export type UserProfile = z.infer<typeof UserProfileSchema>;

const EmployeeBaseSchema = z.object({
  employee_code: EmployeeCodeSchema,
  full_name: NonEmptyTrimmed(160),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Email tidak valid')
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  phone: PhoneSchema.nullable().optional().or(z.literal('').transform(() => null)),
  role: z.enum(USER_ROLES).default('employee'),
  region_id: UuidSchema.nullable(),
  work_location_id: UuidSchema.nullable().optional(),
  position: OptionalText(120),
  base_salary: MoneySchema.nullable().optional(),
  annual_leave_quota: z.coerce
    .number()
    .int()
    .min(0)
    .max(60)
    .default(APP_CONSTANTS.DEFAULT_ANNUAL_LEAVE_QUOTA),
  is_flexible_location: z.boolean().default(false),
  contract_start: IsoDateSchema.nullable().optional(),
  contract_end: IsoDateSchema.nullable().optional(),
  is_active: z.boolean().default(true),
});

const contractRefine = (
  v: { contract_start?: string | null; contract_end?: string | null },
  ctx: z.RefinementCtx,
) => {
  if (v.contract_start && v.contract_end && v.contract_end < v.contract_start) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['contract_end'],
      message: 'Akhir kontrak harus >= awal kontrak',
    });
  }
};

const roleRegionRefine = (
  v: { role?: (typeof USER_ROLES)[number]; region_id?: string | null },
  ctx: z.RefinementCtx,
) => {
  if (v.role && v.role !== 'super_admin' && !v.region_id) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['region_id'],
      message: 'Wilayah wajib diisi untuk Admin Wilayah & Karyawan',
    });
  }
};

export const EmployeeCreateSchema = EmployeeBaseSchema.extend({
  /** Initial password. If omitted the API generates one (returned once). */
  password: z.string().min(8, 'Password minimal 8 karakter').max(72).optional(),
})
  .superRefine(contractRefine)
  .superRefine(roleRegionRefine);
export type EmployeeCreate = z.infer<typeof EmployeeCreateSchema>;

export const EmployeeUpdateSchema = EmployeeBaseSchema.partial().superRefine(contractRefine);
export type EmployeeUpdate = z.infer<typeof EmployeeUpdateSchema>;

/** Employees may only update a limited set of their own fields. */
export const SelfProfileUpdateSchema = z.object({
  phone: PhoneSchema.nullable(),
});
export type SelfProfileUpdate = z.infer<typeof SelfProfileUpdateSchema>;

/** One row from the Excel/CSV bulk import file (references by code, resolved server-side). */
export const EmployeeBulkImportRowSchema = z
  .object({
    employee_code: EmployeeCodeSchema,
    full_name: NonEmptyTrimmed(160),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email('Email tidak valid')
      .optional()
      .or(z.literal('').transform(() => undefined)),
    phone: z.coerce.string().trim().optional(),
    region_code: z.string().trim().toUpperCase().min(2, 'Kode wilayah wajib diisi'),
    work_location_name: z.string().trim().optional(),
    position: z.string().trim().max(120).optional(),
    base_salary: z.coerce.number().min(0).optional(),
    annual_leave_quota: z.coerce.number().int().min(0).max(60).optional(),
    is_flexible_location: z
      .union([z.boolean(), z.string()])
      .transform((v) => (typeof v === 'boolean' ? v : ['ya', 'yes', 'true', '1', 'y'].includes(v.toLowerCase())))
      .optional(),
    contract_start: IsoDateSchema.optional(),
    contract_end: IsoDateSchema.optional(),
  })
  .superRefine(contractRefine);
export type EmployeeBulkImportRow = z.infer<typeof EmployeeBulkImportRowSchema>;

export const EmployeeBulkImportSchema = z
  .object({
    rows: z.array(EmployeeBulkImportRowSchema).min(1).max(APP_CONSTANTS.BULK_IMPORT_MAX_ROWS),
    default_password: z.string().min(8).max(72).optional(),
  })
  .superRefine((v, ctx) => {
    const seen = new Map<string, number>();
    v.rows.forEach((row, i) => {
      const prev = seen.get(row.employee_code);
      if (prev !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rows', i, 'employee_code'],
          message: `NIK duplikat dengan baris ${prev + 1}`,
        });
      } else {
        seen.set(row.employee_code, i);
      }
    });
  });
export type EmployeeBulkImport = z.infer<typeof EmployeeBulkImportSchema>;

export const BulkImportRowResultSchema = z.object({
  row: z.number().int(),
  employee_code: z.string(),
  success: z.boolean(),
  user_id: UuidSchema.optional(),
  error: z.string().optional(),
});
export type BulkImportRowResult = z.infer<typeof BulkImportRowResultSchema>;

export const EmployeeListQuerySchema = z.object({
  region_id: UuidSchema.optional(),
  work_location_id: UuidSchema.optional(),
  role: z.enum(USER_ROLES).optional(),
  is_active: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  contract_expiring: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type EmployeeListQuery = z.infer<typeof EmployeeListQuerySchema>;
