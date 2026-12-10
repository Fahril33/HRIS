import { z } from 'zod';
import { APP_CONSTANTS } from '@hris/shared';

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  SUPABASE_JWT_SECRET: z.string().min(1),
  EMPLOYEE_EMAIL_DOMAIN: z.string().min(3).default(APP_CONSTANTS.DEFAULT_EMPLOYEE_EMAIL_DOMAIN),
  SIGNED_URL_EXPIRES_SECONDS: z.coerce
    .number()
    .int()
    .min(30)
    .max(3600)
    .default(APP_CONSTANTS.SIGNED_URL_DEFAULT_EXPIRES_S),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment variables:\n${issues}\nSee apps/api/.env.example`);
  }
  return parsed.data;
}
