import { z } from 'zod';
import { APPLICANT_STAGES, JOB_POSTING_STATUSES } from '../constants/statuses';
import { CV_MAX_BYTES, CV_MIME_TYPES } from '../constants/storage';
import { IsoDateSchema, NonEmptyTrimmed, OptionalText, PhoneSchema, TimestampsSchema, UuidSchema } from './common';
import { EmployeeCodeSchema } from './employee';

export const JobPostingSchema = z
  .object({
    id: UuidSchema,
    region_id: UuidSchema,
    title: z.string(),
    description: z.string(),
    requirements: z.string().nullable(),
    quota: z.number().int(),
    status: z.enum(JOB_POSTING_STATUSES),
    closes_at: z.string().nullable(),
  })
  .merge(TimestampsSchema);
export type JobPosting = z.infer<typeof JobPostingSchema>;

export const JobPostingCreateSchema = z.object({
  region_id: UuidSchema,
  title: NonEmptyTrimmed(160),
  description: z.string().trim().min(10, 'Deskripsi minimal 10 karakter').max(10_000),
  requirements: OptionalText(10_000),
  quota: z.coerce.number().int().min(1).max(10_000).default(1),
  status: z.enum(JOB_POSTING_STATUSES).default('draft'),
  closes_at: IsoDateSchema.nullable().optional(),
});
export type JobPostingCreate = z.infer<typeof JobPostingCreateSchema>;
export const JobPostingUpdateSchema = JobPostingCreateSchema.partial();
export type JobPostingUpdate = z.infer<typeof JobPostingUpdateSchema>;

export const ApplicantSchema = z
  .object({
    id: UuidSchema,
    job_posting_id: UuidSchema,
    region_id: UuidSchema,
    full_name: z.string(),
    nik: z.string(),
    email: z.string().nullable(),
    phone: z.string(),
    education: z.string().nullable(),
    cv_path: z.string(),
    stage: z.enum(APPLICANT_STAGES),
    notes: z.string().nullable(),
    converted_employee_id: UuidSchema.nullable(),
  })
  .merge(TimestampsSchema);
export type Applicant = z.infer<typeof ApplicantSchema>;

/** NIK KTP (16 digit) for applicants. */
export const KtpNikSchema = z.string().trim().regex(/^\d{16}$/, 'NIK KTP harus 16 digit angka');

/** Public application form (no login). `cv_path` is the uploaded object in recruitment-cvs/public/. */
export const ApplicantPublicCreateSchema = z.object({
  job_posting_id: UuidSchema,
  full_name: NonEmptyTrimmed(160),
  nik: KtpNikSchema,
  email: z.string().trim().toLowerCase().email('Email tidak valid').nullable().optional(),
  phone: PhoneSchema,
  education: OptionalText(120),
  cv_path: z
    .string()
    .regex(/^public\/[\w.-]+$/, 'Path CV tidak valid'),
});
export type ApplicantPublicCreate = z.infer<typeof ApplicantPublicCreateSchema>;

/** Client-side CV file validation (browser `File`-like shape). */
export const CvFileSchema = z.object({
  size: z.number().max(CV_MAX_BYTES, 'Ukuran CV maksimal 2 MB'),
  type: z.enum(CV_MIME_TYPES, { errorMap: () => ({ message: 'CV harus berformat PDF atau JPG' }) }),
});

export const ApplicantStageUpdateSchema = z.object({
  stage: z.enum(APPLICANT_STAGES),
  notes: OptionalText(2000),
});
export type ApplicantStageUpdate = z.infer<typeof ApplicantStageUpdateSchema>;

export const ConvertApplicantSchema = z.object({
  employee_code: EmployeeCodeSchema,
  work_location_id: UuidSchema.nullable().optional(),
  position: OptionalText(120),
  base_salary: z.coerce.number().min(0).nullable().optional(),
  contract_start: IsoDateSchema.nullable().optional(),
  contract_end: IsoDateSchema.nullable().optional(),
  password: z.string().min(8).max(72).optional(),
});
export type ConvertApplicant = z.infer<typeof ConvertApplicantSchema>;
