import { z } from 'zod';
import { USER_ROLES } from '../constants/roles';
import { isEmail, isNik } from '../utils/nik';
import { UuidSchema } from './common';

export const LoginSchema = z.object({
  /** Email or NIK (employee_code). */
  identifier: z
    .string()
    .trim()
    .min(3, 'Masukkan Email atau NIK')
    .max(160)
    .refine((v) => (v.includes('@') ? isEmail(v) : isNik(v)), 'Format Email atau NIK tidak valid'),
  password: z
    .string()
    .min(1, 'Kata sandi wajib diisi')
    .refine((v) => v.trim().length > 0, 'Kata sandi tidak boleh hanya berisi spasi')
    .refine((v) => utf8ByteLength(v) <= 72, 'Kata sandi maksimal 72 byte'),
});
export type LoginInput = z.infer<typeof LoginSchema>;

export const AuthUserSchema = z.object({
  id: UuidSchema,
  employee_code: z.string(),
  full_name: z.string(),
  email: z.string().nullable(),
  avatar_url: z.string().nullable().optional(),
  role: z.enum(USER_ROLES),
  region_id: UuidSchema.nullable(),
  work_location_id: UuidSchema.nullable(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const AuthSessionSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string(),
  expires_at: z.number().int(),
  user: AuthUserSchema,
});
export type AuthSession = z.infer<typeof AuthSessionSchema>;

export const RefreshTokenSchema = z.object({
  refresh_token: z.string().min(10),
});
export type RefreshTokenInput = z.infer<typeof RefreshTokenSchema>;

function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1; // surrogate pair
    } else bytes += 3;
  }
  return bytes;
}

export const ChangePasswordSchema = z
  .object({
    current_password: z
      .string()
      .min(1, 'Kata sandi saat ini wajib diisi')
      .refine((v) => v.trim().length > 0, 'Kata sandi saat ini tidak boleh hanya berisi spasi')
      .refine((v) => utf8ByteLength(v) <= 72, 'Kata sandi saat ini maksimal 72 byte'),
    new_password: z
      .string()
      .min(8, 'Kata sandi baru minimal 8 karakter')
      .refine(
        (v) => v.trim().length >= 8,
        'Kata sandi baru minimal 8 karakter (spasi di awal/akhir tidak dihitung)',
      )
      .refine((v) => utf8ByteLength(v) <= 72, 'Kata sandi baru maksimal 72 byte'),
    confirm_password: z.string().min(1, 'Konfirmasi kata sandi baru wajib diisi'),
  })
  .refine((v) => v.new_password !== v.current_password, {
    message: 'Kata sandi baru harus berbeda dari kata sandi saat ini',
    path: ['new_password'],
  })
  .refine((v) => v.new_password === v.confirm_password, {
    message: 'Konfirmasi kata sandi tidak sama',
    path: ['confirm_password'],
  });
export type ChangePasswordInput = z.infer<typeof ChangePasswordSchema>;

export const AdminResetPasswordSchema = z.object({
  new_password: z
    .string()
    .min(8, 'Kata sandi minimal 8 karakter')
    .refine(
      (v) => v.trim().length >= 8,
      'Kata sandi minimal 8 karakter (spasi di awal/akhir tidak dihitung)',
    )
    .refine((v) => utf8ByteLength(v) <= 72, 'Kata sandi maksimal 72 byte'),
});
export type AdminResetPassword = z.infer<typeof AdminResetPasswordSchema>;

export const SignedUrlRequestSchema = z.object({
  bucket: z.enum(['attendance-photos', 'ess-attachments', 'recruitment-cvs']),
  path: z.string().min(1).max(500),
  expires_in: z.coerce.number().int().min(30).max(3600).optional(),
});
export type SignedUrlRequest = z.infer<typeof SignedUrlRequestSchema>;

export const SignedUploadRequestSchema = z.object({
  file_name: z.string().min(1).max(200),
  content_type: z.string().min(1).max(100),
  size: z.number().int().min(1),
});
export type SignedUploadRequest = z.infer<typeof SignedUploadRequestSchema>;
