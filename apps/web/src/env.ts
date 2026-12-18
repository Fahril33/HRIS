import { z } from 'zod';
import { DEFAULT_LOCALE } from '@hris/shared';

const WebEnvSchema = z.object({
  NEXT_PUBLIC_API_BASE_URL: z.literal('/api/v1').default('/api/v1'),
  NEXT_PUBLIC_APP_NAME: z.string().default('HRIS Absensi'),
  NEXT_PUBLIC_DEFAULT_LOCALE: z.string().default(DEFAULT_LOCALE),
});

export type WebEnv = z.infer<typeof WebEnvSchema>;

const parsed = WebEnvSchema.safeParse({
  NEXT_PUBLIC_API_BASE_URL: process.env.NEXT_PUBLIC_API_BASE_URL,
  NEXT_PUBLIC_APP_NAME: process.env.NEXT_PUBLIC_APP_NAME,
  NEXT_PUBLIC_DEFAULT_LOCALE: process.env.NEXT_PUBLIC_DEFAULT_LOCALE,
});

export const envError: string | null = parsed.success
  ? null
  : parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');

export const env: WebEnv = parsed.success ? parsed.data : WebEnvSchema.parse({});
