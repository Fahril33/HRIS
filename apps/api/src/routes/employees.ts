import { Hono } from 'hono';
import {
  APP_CONSTANTS,
  AdminResetPasswordSchema,
  DEFAULT_TIMEZONE,
  EmployeeBulkImportSchema,
  EmployeeCreateSchema,
  EmployeeListQuerySchema,
  EmployeeUpdateSchema,
  PaginationQuerySchema,
  buildInternalEmail,
  buildPaginationMeta,
  type BulkImportRowResult,
} from '@hris/shared';
import {
  fail,
  mapSupabaseError,
  ok,
  paginateRange,
  parseBody,
  parseQuery,
  parseUuidParam,
  sanitizeSearchTerm,
} from '../lib/http';
import { addDays, generateTemporaryPassword, getTodayLocal } from '../lib/timezone';
import { regionScope, requireAuth, requireRole } from '../middleware/auth';
import type { AppBindings } from '../types/hono';

const EMPLOYEE_SELECT =
  'id, employee_code, full_name, email, auth_email, phone, role, region_id, work_location_id, position, base_salary, annual_leave_quota, is_flexible_location, contract_start, contract_end, is_active, created_at, updated_at, region:regions(id, code, name, timezone), work_location:work_locations(id, name)';

const ALLOWED_SORT_COLUMNS = new Set([
  'employee_code',
  'full_name',
  'created_at',
  'contract_end',
  'role',
  'is_active',
]);

export function createEmployeeRoutes() {
  const router = new Hono<AppBindings>();

  router.use('*', requireAuth(), requireRole('super_admin', 'branch_admin'));

  router.get('/', async (c) => {
    const pageQ = parseQuery(c, PaginationQuerySchema);
    if (!pageQ.ok) return pageQ.response;

    const filterQ = parseQuery(c, EmployeeListQuerySchema);
    if (!filterQ.ok) return filterQ.response;

    const auth = c.get('auth');
    const scope = regionScope(auth, filterQ.data.region_id);
    if (!scope.ok) {
      return fail(c, 403, 'FORBIDDEN', scope.message);
    }

    const supabaseUser = c.get('supabaseUser');
    const { page, page_size, search, sort_by, sort_dir } = pageQ.data;
    const { work_location_id, role, is_active, contract_expiring } = filterQ.data;
    const { from, to } = paginateRange(page, page_size);

    let query = supabaseUser
      .from('users_profile')
      .select(EMPLOYEE_SELECT, { count: 'exact' });

    if (scope.regionId) query = query.eq('region_id', scope.regionId);
    if (work_location_id) query = query.eq('work_location_id', work_location_id);
    if (role) query = query.eq('role', role);
    if (is_active !== undefined) query = query.eq('is_active', is_active);

    if (contract_expiring) {
      const today = getTodayLocal(DEFAULT_TIMEZONE);
      const cutoff = addDays(today, APP_CONSTANTS.CONTRACT_EXPIRY_ALERT_DAYS);
      query = query
        .eq('is_active', true)
        .not('contract_end', 'is', null)
        .gte('contract_end', today)
        .lte('contract_end', cutoff);
    }

    if (search) {
      const clean = sanitizeSearchTerm(search);
      if (clean) {
        query = query.or(
          `full_name.ilike.%${clean}%,employee_code.ilike.%${clean}%,email.ilike.%${clean}%,position.ilike.%${clean}%`,
        );
      }
    }

    const sortCol = sort_by && ALLOWED_SORT_COLUMNS.has(sort_by) ? sort_by : 'full_name';
    const { data, error, count } = await query
      .order(sortCol, { ascending: sort_dir === 'asc' })
      .range(from, to);

    if (error) {
      return mapSupabaseError(c, error, 'Gagal memuat data karyawan');
    }

    return ok(c, data ?? [], 200, buildPaginationMeta(page, page_size, count ?? 0));
  });

  router.get('/:id', async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');

    const { data, error } = await supabaseUser
      .from('users_profile')
      .select(EMPLOYEE_SELECT)
      .eq('id', idParam.id)
      .maybeSingle();

    if (error) {
      return mapSupabaseError(c, error, 'Gagal memuat detail karyawan');
    }
    if (!data) {
      return fail(c, 404, 'NOT_FOUND', 'Karyawan tidak ditemukan');
    }

    const scope = regionScope(auth, data.region_id);
    if (!scope.ok) {
      return fail(c, 403, 'FORBIDDEN', scope.message);
    }

    return ok(c, data);
  });

  router.post('/', async (c) => {
    const parsed = await parseBody(c, EmployeeCreateSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const env = c.get('env');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');
    const body = parsed.data;

    if (auth.profile.role === 'branch_admin') {
      if (body.role === 'super_admin') {
        return fail(c, 403, 'FORBIDDEN', 'Admin Wilayah tidak dapat membuat akun Super Admin');
      }
      const scope = regionScope(auth, body.region_id);
      if (!scope.ok) {
        return fail(c, 403, 'FORBIDDEN', scope.message);
      }
    }

    if (body.work_location_id && body.region_id) {
      const { data: loc, error: locErr } = await supabaseService
        .from('work_locations')
        .select('id, region_id')
        .eq('id', body.work_location_id)
        .maybeSingle();

      if (locErr) {
        return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memverifikasi titik penempatan');
      }
      if (!loc || loc.region_id !== body.region_id) {
        return fail(
          c,
          400,
          'VALIDATION_ERROR',
          'Titik penempatan harus berada di wilayah yang sama dengan karyawan',
        );
      }
    }

    const authEmail =
      body.email && body.email.length > 0
        ? body.email.toLowerCase()
        : buildInternalEmail(body.employee_code, env.EMPLOYEE_EMAIL_DOMAIN);
    const password = body.password ?? generateTemporaryPassword();

    const { data: authCreated, error: authErr } = await supabaseService.auth.admin.createUser({
      email: authEmail,
      password,
      email_confirm: true,
      user_metadata: {
        employee_code: body.employee_code,
        full_name: body.full_name,
      },
    });

    if (authErr || !authCreated.user) {
      const status = authErr?.message?.toLowerCase().includes('already') ? 409 : 400;
      return fail(
        c,
        status,
        status === 409 ? 'CONFLICT' : 'BAD_REQUEST',
        authErr?.message ?? 'Gagal membuat akun autentikasi karyawan',
      );
    }

    const newUserId = authCreated.user.id;
    const { data: profile, error: profileErr } = await supabaseUser
      .from('users_profile')
      .insert({
        id: newUserId,
        employee_code: body.employee_code,
        full_name: body.full_name,
        email: body.email ?? null,
        auth_email: authEmail,
        phone: body.phone ?? null,
        role: body.role,
        region_id: body.region_id,
        work_location_id: body.work_location_id ?? null,
        position: body.position ?? null,
        base_salary: body.base_salary ?? null,
        annual_leave_quota: body.annual_leave_quota,
        is_flexible_location: body.is_flexible_location,
        contract_start: body.contract_start ?? null,
        contract_end: body.contract_end ?? null,
        is_active: body.is_active,
      })
      .select(EMPLOYEE_SELECT)
      .single();

    if (profileErr || !profile) {
      await supabaseService.auth.admin.deleteUser(newUserId);
      return mapSupabaseError(c, profileErr ?? {}, 'Gagal menyimpan profil karyawan');
    }

    return ok(
      c,
      {
        ...profile,
        ...(body.password ? {} : { generated_password: password }),
      },
      201,
    );
  });

  router.post('/bulk-import', async (c) => {
    const parsed = await parseBody(c, EmployeeBulkImportSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const env = c.get('env');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');

    const [{ data: regions, error: regErr }, { data: locations, error: locErr }] = await Promise.all([
      supabaseService.from('regions').select('id, code, is_active'),
      supabaseService.from('work_locations').select('id, region_id, name'),
    ]);

    if (regErr || locErr) {
      return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memuat referensi wilayah dan titik penempatan');
    }

    const regionByCode = new Map<string, { id: string; code: string; is_active: boolean }>();
    for (const r of regions ?? []) {
      regionByCode.set(r.code.toUpperCase(), r);
    }

    const locationByRegionAndName = new Map<string, string>();
    for (const loc of locations ?? []) {
      locationByRegionAndName.set(`${loc.region_id}::${loc.name.trim().toLowerCase()}`, loc.id);
    }

    const results: BulkImportRowResult[] = [];

    for (let i = 0; i < parsed.data.rows.length; i++) {
      const row = parsed.data.rows[i]!;
      const rowNum = i + 1;

      const region = regionByCode.get(row.region_code.toUpperCase());
      if (!region) {
        results.push({
          row: rowNum,
          employee_code: row.employee_code,
          success: false,
          error: `Kode wilayah "${row.region_code}" tidak ditemukan`,
        });
        continue;
      }

      if (auth.profile.role === 'branch_admin' && region.id !== auth.profile.region_id) {
        results.push({
          row: rowNum,
          employee_code: row.employee_code,
          success: false,
          error: 'Anda tidak berhak mengimpor karyawan ke wilayah lain',
        });
        continue;
      }

      let workLocationId: string | null = null;
      if (row.work_location_name && row.work_location_name.trim().length > 0) {
        const key = `${region.id}::${row.work_location_name.trim().toLowerCase()}`;
        const matchedLocId = locationByRegionAndName.get(key);
        if (!matchedLocId) {
          results.push({
            row: rowNum,
            employee_code: row.employee_code,
            success: false,
            error: `Titik penempatan "${row.work_location_name}" tidak ditemukan di wilayah ${region.code}`,
          });
          continue;
        }
        workLocationId = matchedLocId;
      }

      const authEmail = row.email
        ? row.email.toLowerCase()
        : buildInternalEmail(row.employee_code, env.EMPLOYEE_EMAIL_DOMAIN);
      const password = parsed.data.default_password ?? generateTemporaryPassword();

      const { data: authCreated, error: authErr } = await supabaseService.auth.admin.createUser({
        email: authEmail,
        password,
        email_confirm: true,
        user_metadata: {
          employee_code: row.employee_code,
          full_name: row.full_name,
        },
      });

      if (authErr || !authCreated.user) {
        results.push({
          row: rowNum,
          employee_code: row.employee_code,
          success: false,
          error: authErr?.message ?? 'Gagal membuat akun auth',
        });
        continue;
      }

      const userId = authCreated.user.id;
      const { error: profileErr } = await supabaseUser.from('users_profile').insert({
        id: userId,
        employee_code: row.employee_code,
        full_name: row.full_name,
        email: row.email ?? null,
        auth_email: authEmail,
        phone: row.phone ?? null,
        role: 'employee',
        region_id: region.id,
        work_location_id: workLocationId,
        position: row.position ?? null,
        base_salary: row.base_salary ?? null,
        annual_leave_quota: row.annual_leave_quota ?? APP_CONSTANTS.DEFAULT_ANNUAL_LEAVE_QUOTA,
        is_flexible_location: row.is_flexible_location ?? false,
        contract_start: row.contract_start ?? null,
        contract_end: row.contract_end ?? null,
        is_active: true,
      });

      if (profileErr) {
        await supabaseService.auth.admin.deleteUser(userId);
        results.push({
          row: rowNum,
          employee_code: row.employee_code,
          success: false,
          error: profileErr.message,
        });
        continue;
      }

      results.push({
        row: rowNum,
        employee_code: row.employee_code,
        success: true,
        user_id: userId,
      });
    }

    return ok(c, results);
  });

  router.patch('/:id', async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const parsed = await parseBody(c, EmployeeUpdateSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');

    const { data: existing, error: fetchErr } = await supabaseService
      .from('users_profile')
      .select('id, role, region_id, contract_start, contract_end, is_active')
      .eq('id', idParam.id)
      .maybeSingle();

    if (fetchErr) {
      return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memuat profil karyawan');
    }
    if (!existing) {
      return fail(c, 404, 'NOT_FOUND', 'Karyawan tidak ditemukan');
    }

    const body = parsed.data;
    if (auth.profile.role === 'branch_admin') {
      if (existing.role === 'super_admin' || body.role === 'super_admin') {
        return fail(c, 403, 'FORBIDDEN', 'Admin Wilayah tidak dapat mengubah data Super Admin');
      }
      if (existing.region_id !== auth.profile.region_id) {
        return fail(c, 403, 'FORBIDDEN', 'Anda tidak berhak mengubah karyawan wilayah lain');
      }
      if (body.region_id !== undefined && body.region_id !== auth.profile.region_id) {
        return fail(c, 403, 'FORBIDDEN', 'Admin Wilayah tidak dapat memindahkan karyawan ke wilayah lain');
      }
    }

    const nextContractStart = body.contract_start !== undefined ? body.contract_start : existing.contract_start;
    const nextContractEnd = body.contract_end !== undefined ? body.contract_end : existing.contract_end;
    if (nextContractStart && nextContractEnd && nextContractEnd < nextContractStart) {
      return fail(c, 400, 'VALIDATION_ERROR', 'Akhir kontrak harus >= awal kontrak');
    }

    const nextRole = body.role ?? existing.role;
    const nextRegionId = body.region_id !== undefined ? body.region_id : existing.region_id;
    if (nextRole !== 'super_admin' && !nextRegionId) {
      return fail(c, 400, 'VALIDATION_ERROR', 'Wilayah wajib diisi untuk Admin Wilayah & Karyawan');
    }

    if (body.work_location_id && nextRegionId) {
      const { data: loc } = await supabaseService
        .from('work_locations')
        .select('id, region_id')
        .eq('id', body.work_location_id)
        .maybeSingle();
      if (!loc || loc.region_id !== nextRegionId) {
        return fail(
          c,
          400,
          'VALIDATION_ERROR',
          'Titik penempatan harus berada di wilayah yang sama dengan karyawan',
        );
      }
    }

    const { data: updated, error: updateErr } = await supabaseUser
      .from('users_profile')
      .update(body)
      .eq('id', idParam.id)
      .select(EMPLOYEE_SELECT)
      .single();

    if (updateErr) {
      return mapSupabaseError(c, updateErr, 'Gagal memperbarui data karyawan');
    }

    if (body.is_active !== undefined && body.is_active !== existing.is_active) {
      await supabaseService.auth.admin.updateUserById(idParam.id, {
        ban_duration: body.is_active ? 'none' : '876000h',
      });
    }

    return ok(c, updated);
  });

  router.post('/:id/deactivate', async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const auth = c.get('auth');
    if (idParam.id === auth.userId) {
      return fail(c, 400, 'BAD_REQUEST', 'Anda tidak dapat menonaktifkan akun sendiri');
    }

    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');

    const { data: existing, error: fetchErr } = await supabaseService
      .from('users_profile')
      .select('id, role, region_id')
      .eq('id', idParam.id)
      .maybeSingle();

    if (fetchErr) {
      return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memuat profil karyawan');
    }
    if (!existing) {
      return fail(c, 404, 'NOT_FOUND', 'Karyawan tidak ditemukan');
    }

    if (auth.profile.role === 'branch_admin') {
      if (existing.role === 'super_admin' || existing.region_id !== auth.profile.region_id) {
        return fail(c, 403, 'FORBIDDEN', 'Anda tidak berhak menonaktifkan akun ini');
      }
    }

    const { data: updated, error: updateErr } = await supabaseUser
      .from('users_profile')
      .update({ is_active: false })
      .eq('id', idParam.id)
      .select(EMPLOYEE_SELECT)
      .single();

    if (updateErr) {
      return mapSupabaseError(c, updateErr, 'Gagal menonaktifkan karyawan');
    }

    await supabaseService.auth.admin.updateUserById(idParam.id, {
      ban_duration: '876000h',
    });

    return ok(c, updated);
  });

  router.post('/:id/reset-password', async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const parsed = await parseBody(c, AdminResetPasswordSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const supabaseService = c.get('supabaseService');

    const { data: existing, error: fetchErr } = await supabaseService
      .from('users_profile')
      .select('id, role, region_id')
      .eq('id', idParam.id)
      .maybeSingle();

    if (fetchErr) {
      return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memuat profil karyawan');
    }
    if (!existing) {
      return fail(c, 404, 'NOT_FOUND', 'Karyawan tidak ditemukan');
    }

    if (auth.profile.role === 'branch_admin') {
      if (existing.role === 'super_admin' || existing.region_id !== auth.profile.region_id) {
        return fail(c, 403, 'FORBIDDEN', 'Anda tidak berhak mereset password akun ini');
      }
    }

    const { error: resetErr } = await supabaseService.auth.admin.updateUserById(idParam.id, {
      password: parsed.data.new_password,
    });

    if (resetErr) {
      return fail(c, 400, 'BAD_REQUEST', resetErr.message || 'Gagal mereset password');
    }

    return ok(c, { reset: true, employee_id: idParam.id });
  });

  return router;
}
