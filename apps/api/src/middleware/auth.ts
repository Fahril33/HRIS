import type { MiddlewareHandler } from 'hono';
import { jwtVerify } from 'jose';
import {
  DEFAULT_LOCALE,
  DEFAULT_TIMEZONE,
  RequestMetaSchema,
  UuidSchema,
  type UserRole,
} from '@hris/shared';
import { fail } from '../lib/http';
import type { AppBindings, AuthContext } from '../types/hono';

const PROFILE_SELECT =
  'id, employee_code, full_name, email, role, region_id, work_location_id, is_active';

/** Extract Bearer token from Authorization header. */
export function extractBearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  return token && token.length > 0 ? token : null;
}

/** Verify a Supabase HS256 JWT and return its `sub` UUID claim. */
export async function verifySupabaseJwt(token: string, jwtSecret: string): Promise<string> {
  const key = new TextEncoder().encode(jwtSecret);
  const { payload } = await jwtVerify(token, key, { algorithms: ['HS256'] });
  const parsed = UuidSchema.safeParse(payload.sub);
  if (!parsed.success) {
    throw new Error('INVALID_SUB_CLAIM');
  }
  return parsed.data;
}

/** Parse localization metadata headers carried by the frontend. */
export function extractRequestMeta(headers: {
  locale?: string;
  timezone?: string;
}): AuthContext['requestMeta'] {
  const parsed = RequestMetaSchema.safeParse({
    locale: headers.locale || DEFAULT_LOCALE,
    timezone: headers.timezone || DEFAULT_TIMEZONE,
    language: (headers.locale || DEFAULT_LOCALE).split('-')[0] || 'id',
  });
  return parsed.success
    ? parsed.data
    : { locale: DEFAULT_LOCALE, timezone: DEFAULT_TIMEZONE, language: 'id' };
}

/**
 * Verify Supabase JWT via `jose` against `SUPABASE_JWT_SECRET`,
 * then load the active `users_profile` row into Hono context.
 */
export function requireAuth(): MiddlewareHandler<AppBindings> {
  return async (c, next) => {
    const token = extractBearerToken(c.req.header('Authorization'));
    if (!token) {
      return fail(c, 401, 'UNAUTHORIZED', 'Token autentikasi diperlukan');
    }

    const env = c.get('env');
    const clients = c.get('clients');

    let userId: string;
    try {
      userId = await verifySupabaseJwt(token, env.SUPABASE_JWT_SECRET);
    } catch {
      return fail(c, 401, 'UNAUTHORIZED', 'Sesi tidak valid atau telah berakhir');
    }

    const serviceClient = clients.createServiceClient(env);
    const { data: profile, error } = await serviceClient
      .from('users_profile')
      .select(PROFILE_SELECT)
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memuat profil pengguna');
    }
    if (!profile) {
      return fail(c, 401, 'UNAUTHORIZED', 'Profil pengguna tidak ditemukan');
    }
    if (!profile.is_active) {
      return fail(c, 403, 'FORBIDDEN', 'Akun Anda tidak aktif. Hubungi admin wilayah.');
    }

    const requestMeta = extractRequestMeta({
      locale: c.req.header('X-Request-Locale'),
      timezone: c.req.header('X-Request-Timezone'),
    });

    c.set('auth', {
      userId,
      accessToken: token,
      profile: {
        id: profile.id,
        employee_code: profile.employee_code,
        full_name: profile.full_name,
        email: profile.email,
        role: profile.role,
        region_id: profile.region_id,
        work_location_id: profile.work_location_id,
        is_active: profile.is_active,
      },
      requestMeta,
    });
    c.set('supabaseUser', clients.createUserClient(env, token));
    c.set('supabaseService', serviceClient);

    await next();
  };
}

/** Restrict an authenticated route to one or more roles. */
export function requireRole(...roles: UserRole[]): MiddlewareHandler<AppBindings> {
  return async (c, next) => {
    const auth = c.get('auth');
    if (!auth) {
      return fail(c, 401, 'UNAUTHORIZED', 'Autentikasi diperlukan');
    }
    if (!roles.includes(auth.profile.role)) {
      return fail(c, 403, 'FORBIDDEN', 'Anda tidak memiliki hak akses untuk tindakan ini');
    }
    await next();
  };
}

export type RegionScopeResult =
  | { ok: true; regionId: string | null }
  | { ok: false; message: string };

/**
 * Resolve effective region filter for the caller:
 * - `super_admin`: unrestricted (uses `requestedRegionId ?? null`).
 * - `branch_admin` / `employee`: strictly locked to own `region_id`; rejects mismatched `requestedRegionId`.
 */
export function regionScope(
  auth: AuthContext,
  requestedRegionId?: string | null,
): RegionScopeResult {
  if (auth.profile.role === 'super_admin') {
    return { ok: true, regionId: requestedRegionId ?? null };
  }

  const ownRegion = auth.profile.region_id;
  if (!ownRegion) {
    return { ok: false, message: 'Akun Anda belum terikat ke wilayah operasional' };
  }
  if (requestedRegionId && requestedRegionId !== ownRegion) {
    return { ok: false, message: 'Anda tidak berhak mengakses data wilayah lain' };
  }
  return { ok: true, regionId: ownRegion };
}
