import { Hono } from 'hono';
import {
  ChangePasswordSchema,
  LoginSchema,
  RefreshTokenSchema,
  SelfProfileUpdateSchema,
  detectLoginIdentifier,
  normalizeNik,
  type AuthSession,
} from '@hris/shared';
import { fail, mapSupabaseError, ok, parseBody } from '../lib/http';
import { requireAuth } from '../middleware/auth';
import type { AppBindings } from '../types/hono';

const AUTH_PROFILE_FIELDS =
  'id, employee_code, full_name, email, role, region_id, work_location_id, is_active';

function buildSessionPayload(
  session: { access_token: string; refresh_token: string; expires_at?: number; expires_in?: number },
  profile: {
    id: string;
    employee_code: string;
    full_name: string;
    email: string | null;
    role: AuthSession['user']['role'];
    region_id: string | null;
    work_location_id: string | null;
  },
): AuthSession {
  const expiresAt =
    session.expires_at ?? Math.floor(Date.now() / 1000) + (session.expires_in ?? 3600);
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: expiresAt,
    user: {
      id: profile.id,
      employee_code: profile.employee_code,
      full_name: profile.full_name,
      email: profile.email,
      role: profile.role,
      region_id: profile.region_id,
      work_location_id: profile.work_location_id,
    },
  };
}

export function createAuthRoutes() {
  const router = new Hono<AppBindings>();

  router.post('/login', async (c) => {
    const parsed = await parseBody(c, LoginSchema);
    if (!parsed.ok) return parsed.response;

    const env = c.get('env');
    const clients = c.get('clients');
    const serviceClient = clients.createServiceClient(env);
    const anonClient = clients.createAnonClient(env);

    const { identifier, password } = parsed.data;
    let authEmail: string;

    if (detectLoginIdentifier(identifier) === 'email') {
      authEmail = identifier.trim().toLowerCase();
    } else {
      const { data: resolvedEmail, error: rpcErr } = await serviceClient.rpc('get_login_email', {
        p_employee_code: normalizeNik(identifier),
      });
      if (rpcErr) {
        return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memverifikasi NIK karyawan');
      }
      if (!resolvedEmail) {
        return fail(c, 401, 'UNAUTHORIZED', 'NIK atau password salah');
      }
      authEmail = resolvedEmail;
    }

    const { data: signInData, error: signInErr } = await anonClient.auth.signInWithPassword({
      email: authEmail,
      password,
    });

    if (signInErr || !signInData.session || !signInData.user) {
      return fail(c, 401, 'UNAUTHORIZED', 'Email/NIK atau password salah');
    }

    const { data: profile, error: profileErr } = await serviceClient
      .from('users_profile')
      .select(AUTH_PROFILE_FIELDS)
      .eq('id', signInData.user.id)
      .maybeSingle();

    if (profileErr) {
      return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memuat profil pengguna');
    }
    if (!profile) {
      return fail(c, 401, 'UNAUTHORIZED', 'Profil karyawan tidak ditemukan');
    }
    if (!profile.is_active) {
      return fail(c, 403, 'FORBIDDEN', 'Akun Anda tidak aktif. Hubungi admin wilayah.');
    }

    return ok(c, buildSessionPayload(signInData.session, profile));
  });

  router.post('/refresh', async (c) => {
    const parsed = await parseBody(c, RefreshTokenSchema);
    if (!parsed.ok) return parsed.response;

    const env = c.get('env');
    const clients = c.get('clients');
    const serviceClient = clients.createServiceClient(env);
    const anonClient = clients.createAnonClient(env);

    const { data: refreshData, error: refreshErr } = await anonClient.auth.refreshSession({
      refresh_token: parsed.data.refresh_token,
    });

    if (refreshErr || !refreshData.session || !refreshData.user) {
      return fail(c, 401, 'UNAUTHORIZED', 'Sesi tidak valid atau telah berakhir');
    }

    const { data: profile, error: profileErr } = await serviceClient
      .from('users_profile')
      .select(AUTH_PROFILE_FIELDS)
      .eq('id', refreshData.user.id)
      .maybeSingle();

    if (profileErr) {
      return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memuat profil pengguna');
    }
    if (!profile) {
      return fail(c, 401, 'UNAUTHORIZED', 'Profil karyawan tidak ditemukan');
    }
    if (!profile.is_active) {
      return fail(c, 403, 'FORBIDDEN', 'Akun Anda tidak aktif. Hubungi admin wilayah.');
    }

    return ok(c, buildSessionPayload(refreshData.session, profile));
  });

  router.get('/me', requireAuth(), async (c) => {
    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');

    const { data, error } = await supabaseUser
      .from('users_profile')
      .select(
        'id, employee_code, full_name, email, phone, role, region_id, work_location_id, position, base_salary, annual_leave_quota, is_flexible_location, contract_start, contract_end, is_active, created_at, updated_at, region:regions(id, code, name, timezone, work_days), work_location:work_locations(id, name, address, latitude, longitude, radius_meters)',
      )
      .eq('id', auth.userId)
      .single();

    if (error) {
      return mapSupabaseError(c, error, 'Gagal memuat profil');
    }
    return ok(c, data);
  });

  router.patch('/me', requireAuth(), async (c) => {
    const parsed = await parseBody(c, SelfProfileUpdateSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');

    const { data, error } = await supabaseUser
      .from('users_profile')
      .update({ phone: parsed.data.phone })
      .eq('id', auth.userId)
      .select()
      .single();

    if (error) {
      return mapSupabaseError(c, error, 'Gagal memperbarui profil');
    }
    return ok(c, data);
  });

  router.post('/change-password', requireAuth(), async (c) => {
    const parsed = await parseBody(c, ChangePasswordSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const supabaseService = c.get('supabaseService');

    const { error } = await supabaseService.auth.admin.updateUserById(auth.userId, {
      password: parsed.data.new_password,
    });

    if (error) {
      return fail(c, 400, 'BAD_REQUEST', error.message || 'Gagal mengganti password');
    }

    return ok(c, { updated: true });
  });

  return router;
}
