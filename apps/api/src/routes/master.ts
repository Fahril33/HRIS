import { Hono } from 'hono';
import { z } from 'zod';
import {
  BulkShiftAssignmentSchema,
  EmployeeShiftDefaultSchema,
  EmployeeShiftOverrideSchema,
  HolidayCreateSchema,
  HolidayUpdateSchema,
  IsoDateSchema,
  PaginationQuerySchema,
  RegionCreateSchema,
  RegionUpdateSchema,
  ShiftCreateSchema,
  ShiftUpdateSchema,
  UuidSchema,
  WorkLocationCreateSchema,
  WorkLocationUpdateSchema,
  buildPaginationMeta,
  timeToMinutes,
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
import { regionScope, requireAuth, requireRole } from '../middleware/auth';
import type { AppBindings } from '../types/hono';

const BoolParam = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true')
  .optional();

export function createRegionRoutes() {
  const router = new Hono<AppBindings>();
  router.use('*', requireAuth());

  router.get('/', async (c) => {
    const q = parseQuery(
      c,
      z.object({
        is_active: BoolParam,
        search: z.string().trim().max(100).optional(),
      }),
    );
    if (!q.ok) return q.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');

    let query = supabaseUser.from('regions').select('*');
    if (auth.profile.role !== 'super_admin') {
      if (!auth.profile.region_id) {
        return ok(c, []);
      }
      query = query.eq('id', auth.profile.region_id);
    }
    if (q.data.is_active !== undefined) query = query.eq('is_active', q.data.is_active);
    if (q.data.search) {
      const clean = sanitizeSearchTerm(q.data.search);
      if (clean) query = query.or(`name.ilike.%${clean}%,code.ilike.%${clean}%`);
    }

    const { data, error } = await query.order('code', { ascending: true });
    if (error) return mapSupabaseError(c, error, 'Gagal memuat daftar wilayah');
    return ok(c, data ?? []);
  });

  router.post('/', requireRole('super_admin'), async (c) => {
    const parsed = await parseBody(c, RegionCreateSchema);
    if (!parsed.ok) return parsed.response;

    const supabaseUser = c.get('supabaseUser');
    const { data, error } = await supabaseUser
      .from('regions')
      .insert(parsed.data)
      .select()
      .single();

    if (error) return mapSupabaseError(c, error, 'Gagal membuat wilayah');
    return ok(c, data, 201);
  });

  router.patch('/:id', requireRole('super_admin'), async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const parsed = await parseBody(c, RegionUpdateSchema);
    if (!parsed.ok) return parsed.response;

    const supabaseUser = c.get('supabaseUser');
    const { data, error } = await supabaseUser
      .from('regions')
      .update(parsed.data)
      .eq('id', idParam.id)
      .select()
      .maybeSingle();

    if (error) return mapSupabaseError(c, error, 'Gagal memperbarui wilayah');
    if (!data) return fail(c, 404, 'NOT_FOUND', 'Wilayah tidak ditemukan');
    return ok(c, data);
  });

  router.delete('/:id', requireRole('super_admin'), async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const supabaseUser = c.get('supabaseUser');
    const { error } = await supabaseUser.from('regions').delete().eq('id', idParam.id);
    if (error) return mapSupabaseError(c, error, 'Gagal menghapus wilayah');
    return ok(c, { deleted: true, id: idParam.id });
  });

  return router;
}

export function createWorkLocationRoutes() {
  const router = new Hono<AppBindings>();
  router.use('*', requireAuth());

  router.get('/', async (c) => {
    const pageQ = parseQuery(c, PaginationQuerySchema);
    if (!pageQ.ok) return pageQ.response;

    const filterQ = parseQuery(
      c,
      z.object({
        region_id: UuidSchema.optional(),
        is_active: BoolParam,
      }),
    );
    if (!filterQ.ok) return filterQ.response;

    const auth = c.get('auth');
    const scope = regionScope(auth, filterQ.data.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

    const supabaseUser = c.get('supabaseUser');
    const { page, page_size, search, sort_dir } = pageQ.data;
    const { from, to } = paginateRange(page, page_size);

    let query = supabaseUser
      .from('work_locations')
      .select('*, region:regions(id, code, name, timezone)', { count: 'exact' });

    if (auth.profile.role === 'employee') {
      if (!auth.profile.work_location_id) {
        return ok(c, [], 200, buildPaginationMeta(page, page_size, 0));
      }
      query = query.eq('id', auth.profile.work_location_id);
    } else if (scope.regionId) {
      query = query.eq('region_id', scope.regionId);
    }

    if (filterQ.data.is_active !== undefined) query = query.eq('is_active', filterQ.data.is_active);
    if (search) {
      const clean = sanitizeSearchTerm(search);
      if (clean) query = query.or(`name.ilike.%${clean}%,address.ilike.%${clean}%`);
    }

    const { data, error, count } = await query
      .order('name', { ascending: sort_dir === 'asc' })
      .range(from, to);

    if (error) return mapSupabaseError(c, error, 'Gagal memuat titik penempatan');
    return ok(c, data ?? [], 200, buildPaginationMeta(page, page_size, count ?? 0));
  });

  router.post('/', requireRole('super_admin', 'branch_admin'), async (c) => {
    const parsed = await parseBody(c, WorkLocationCreateSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const scope = regionScope(auth, parsed.data.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

    const supabaseUser = c.get('supabaseUser');
    const { data, error } = await supabaseUser
      .from('work_locations')
      .insert(parsed.data)
      .select()
      .single();

    if (error) return mapSupabaseError(c, error, 'Gagal membuat titik penempatan');
    return ok(c, data, 201);
  });

  router.patch('/:id', requireRole('super_admin', 'branch_admin'), async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const parsed = await parseBody(c, WorkLocationUpdateSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');

    const { data: existing, error: fetchErr } = await supabaseService
      .from('work_locations')
      .select('id, region_id')
      .eq('id', idParam.id)
      .maybeSingle();

    if (fetchErr) return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memuat titik penempatan');
    if (!existing) return fail(c, 404, 'NOT_FOUND', 'Titik penempatan tidak ditemukan');

    const currentScope = regionScope(auth, existing.region_id);
    if (!currentScope.ok) return fail(c, 403, 'FORBIDDEN', currentScope.message);

    if (parsed.data.region_id !== undefined) {
      const nextScope = regionScope(auth, parsed.data.region_id);
      if (!nextScope.ok) return fail(c, 403, 'FORBIDDEN', nextScope.message);
    }

    const { data, error } = await supabaseUser
      .from('work_locations')
      .update(parsed.data)
      .eq('id', idParam.id)
      .select()
      .single();

    if (error) return mapSupabaseError(c, error, 'Gagal memperbarui titik penempatan');
    return ok(c, data);
  });

  router.delete('/:id', requireRole('super_admin', 'branch_admin'), async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');

    const { data: existing } = await supabaseService
      .from('work_locations')
      .select('id, region_id')
      .eq('id', idParam.id)
      .maybeSingle();

    if (!existing) return fail(c, 404, 'NOT_FOUND', 'Titik penempatan tidak ditemukan');
    const scope = regionScope(auth, existing.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

    const { error } = await supabaseUser.from('work_locations').delete().eq('id', idParam.id);
    if (error) return mapSupabaseError(c, error, 'Gagal menghapus titik penempatan');
    return ok(c, { deleted: true, id: idParam.id });
  });

  return router;
}

export function createHolidayRoutes() {
  const router = new Hono<AppBindings>();
  router.use('*', requireAuth());

  router.get('/', async (c) => {
    const filterQ = parseQuery(
      c,
      z.object({
        region_id: UuidSchema.optional(),
        year: z.coerce.number().int().min(2020).max(2100).optional(),
        date_from: IsoDateSchema.optional(),
        date_to: IsoDateSchema.optional(),
      }),
    );
    if (!filterQ.ok) return filterQ.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const { region_id, year, date_from, date_to } = filterQ.data;

    let query = supabaseUser
      .from('holidays')
      .select('*, region:regions(id, code, name)');

    if (auth.profile.role === 'super_admin') {
      if (region_id) {
        query = query.or(`region_id.is.null,region_id.eq.${region_id}`);
      }
    } else {
      if (region_id && region_id !== auth.profile.region_id) {
        return fail(c, 403, 'FORBIDDEN', 'Anda tidak berhak melihat hari libur wilayah lain');
      }
      if (auth.profile.region_id) {
        query = query.or(`region_id.is.null,region_id.eq.${auth.profile.region_id}`);
      } else {
        query = query.is('region_id', null);
      }
    }

    if (year) {
      query = query.gte('holiday_date', `${year}-01-01`).lte('holiday_date', `${year}-12-31`);
    }
    if (date_from) query = query.gte('holiday_date', date_from);
    if (date_to) query = query.lte('holiday_date', date_to);

    const { data, error } = await query.order('holiday_date', { ascending: true });
    if (error) return mapSupabaseError(c, error, 'Gagal memuat hari libur');
    return ok(c, data ?? []);
  });

  router.post('/', requireRole('super_admin', 'branch_admin'), async (c) => {
    const parsed = await parseBody(c, HolidayCreateSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    if (auth.profile.role === 'branch_admin') {
      if (parsed.data.region_id === null) {
        return fail(c, 403, 'FORBIDDEN', 'Hanya Super Admin yang dapat menambah libur nasional');
      }
      const scope = regionScope(auth, parsed.data.region_id);
      if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);
    }

    const supabaseUser = c.get('supabaseUser');
    const { data, error } = await supabaseUser
      .from('holidays')
      .insert(parsed.data)
      .select()
      .single();

    if (error) return mapSupabaseError(c, error, 'Gagal menambahkan hari libur');
    return ok(c, data, 201);
  });

  router.patch('/:id', requireRole('super_admin', 'branch_admin'), async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const parsed = await parseBody(c, HolidayUpdateSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');

    const { data: existing } = await supabaseService
      .from('holidays')
      .select('id, region_id')
      .eq('id', idParam.id)
      .maybeSingle();

    if (!existing) return fail(c, 404, 'NOT_FOUND', 'Hari libur tidak ditemukan');

    if (auth.profile.role === 'branch_admin') {
      if (existing.region_id === null || existing.region_id !== auth.profile.region_id) {
        return fail(c, 403, 'FORBIDDEN', 'Anda tidak berhak mengubah hari libur ini');
      }
      if (parsed.data.region_id !== undefined && parsed.data.region_id !== auth.profile.region_id) {
        return fail(c, 403, 'FORBIDDEN', 'Anda tidak berhak memindahkan wilayah hari libur');
      }
    }

    const { data, error } = await supabaseUser
      .from('holidays')
      .update(parsed.data)
      .eq('id', idParam.id)
      .select()
      .single();

    if (error) return mapSupabaseError(c, error, 'Gagal memperbarui hari libur');
    return ok(c, data);
  });

  router.delete('/:id', requireRole('super_admin', 'branch_admin'), async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');

    const { data: existing } = await supabaseService
      .from('holidays')
      .select('id, region_id')
      .eq('id', idParam.id)
      .maybeSingle();

    if (!existing) return fail(c, 404, 'NOT_FOUND', 'Hari libur tidak ditemukan');

    if (auth.profile.role === 'branch_admin') {
      if (existing.region_id === null || existing.region_id !== auth.profile.region_id) {
        return fail(c, 403, 'FORBIDDEN', 'Anda tidak berhak menghapus hari libur ini');
      }
    }

    const { error } = await supabaseUser.from('holidays').delete().eq('id', idParam.id);
    if (error) return mapSupabaseError(c, error, 'Gagal menghapus hari libur');
    return ok(c, { deleted: true, id: idParam.id });
  });

  return router;
}

export function createShiftRoutes() {
  const router = new Hono<AppBindings>();
  router.use('*', requireAuth());

  router.get('/', async (c) => {
    const filterQ = parseQuery(
      c,
      z.object({
        region_id: UuidSchema.optional(),
        is_active: BoolParam,
      }),
    );
    if (!filterQ.ok) return filterQ.response;

    const auth = c.get('auth');
    const scope = regionScope(auth, filterQ.data.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

    const supabaseUser = c.get('supabaseUser');
    let query = supabaseUser
      .from('shifts')
      .select('*, region:regions(id, code, name)');

    if (scope.regionId) query = query.eq('region_id', scope.regionId);
    if (filterQ.data.is_active !== undefined) query = query.eq('is_active', filterQ.data.is_active);

    const { data, error } = await query.order('start_time', { ascending: true });
    if (error) return mapSupabaseError(c, error, 'Gagal memuat daftar shift');
    return ok(c, data ?? []);
  });

  router.post('/', requireRole('super_admin', 'branch_admin'), async (c) => {
    const parsed = await parseBody(c, ShiftCreateSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const scope = regionScope(auth, parsed.data.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

    const supabaseUser = c.get('supabaseUser');
    const { data, error } = await supabaseUser
      .from('shifts')
      .insert(parsed.data)
      .select()
      .single();

    if (error) return mapSupabaseError(c, error, 'Gagal membuat shift');
    return ok(c, data, 201);
  });

  router.patch('/:id', requireRole('super_admin', 'branch_admin'), async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const parsed = await parseBody(c, ShiftUpdateSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');

    const { data: existing } = await supabaseService
      .from('shifts')
      .select('*')
      .eq('id', idParam.id)
      .maybeSingle();

    if (!existing) return fail(c, 404, 'NOT_FOUND', 'Shift tidak ditemukan');

    const currentScope = regionScope(auth, existing.region_id);
    if (!currentScope.ok) return fail(c, 403, 'FORBIDDEN', currentScope.message);

    if (parsed.data.region_id !== undefined) {
      const nextScope = regionScope(auth, parsed.data.region_id);
      if (!nextScope.ok) return fail(c, 403, 'FORBIDDEN', nextScope.message);
    }

    const startTime = parsed.data.start_time ?? existing.start_time;
    const endTime = parsed.data.end_time ?? existing.end_time;
    const isOvernight = parsed.data.is_overnight ?? existing.is_overnight;
    const startMin = timeToMinutes(startTime);
    const endMin = timeToMinutes(endTime);
    if (startMin === endMin || (!isOvernight && endMin < startMin) || (isOvernight && endMin > startMin)) {
      return fail(c, 400, 'VALIDATION_ERROR', 'Kombinasi jam mulai, jam selesai, dan shift lintas hari tidak valid');
    }

    const { data, error } = await supabaseUser
      .from('shifts')
      .update(parsed.data)
      .eq('id', idParam.id)
      .select()
      .single();

    if (error) return mapSupabaseError(c, error, 'Gagal memperbarui shift');
    return ok(c, data);
  });

  router.delete('/:id', requireRole('super_admin', 'branch_admin'), async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');

    const { data: existing } = await supabaseService
      .from('shifts')
      .select('id, region_id')
      .eq('id', idParam.id)
      .maybeSingle();

    if (!existing) return fail(c, 404, 'NOT_FOUND', 'Shift tidak ditemukan');
    const scope = regionScope(auth, existing.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

    const { error } = await supabaseUser.from('shifts').delete().eq('id', idParam.id);
    if (error) return mapSupabaseError(c, error, 'Gagal menghapus shift');
    return ok(c, { deleted: true, id: idParam.id });
  });

  return router;
}

export function createEmployeeShiftRoutes() {
  const router = new Hono<AppBindings>();
  router.use('*', requireAuth());

  router.get('/', async (c) => {
    const filterQ = parseQuery(
      c,
      z.object({
        employee_id: UuidSchema.optional(),
        region_id: UuidSchema.optional(),
        date_from: IsoDateSchema.optional(),
        date_to: IsoDateSchema.optional(),
      }),
    );
    if (!filterQ.ok) return filterQ.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');
    const { employee_id, region_id, date_from, date_to } = filterQ.data;

    let query = supabaseUser
      .from('employee_shifts')
      .select(
        '*, shift:shifts(id, name, start_time, end_time, is_overnight, late_tolerance_minutes), employee:users_profile!employee_shifts_employee_id_fkey(id, employee_code, full_name, region_id)',
      );

    if (auth.profile.role === 'employee') {
      query = query.eq('employee_id', auth.userId);
    } else {
      const scope = regionScope(auth, region_id);
      if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

      if (employee_id) {
        if (auth.profile.role === 'branch_admin') {
          const { data: emp } = await supabaseService
            .from('users_profile')
            .select('region_id')
            .eq('id', employee_id)
            .maybeSingle();
          if (!emp || emp.region_id !== auth.profile.region_id) {
            return fail(c, 403, 'FORBIDDEN', 'Karyawan berada di wilayah lain');
          }
        }
        query = query.eq('employee_id', employee_id);
      } else if (scope.regionId) {
        const { data: regionEmps } = await supabaseService
          .from('users_profile')
          .select('id')
          .eq('region_id', scope.regionId);
        const ids = (regionEmps ?? []).map((e) => e.id);
        if (ids.length === 0) return ok(c, []);
        query = query.in('employee_id', ids);
      }
    }

    if (date_from && date_to) {
      query = query.or(
        `and(specific_date.gte.${date_from},specific_date.lte.${date_to}),effective_date.lte.${date_to}`,
      );
    } else if (date_from) {
      query = query.or(`specific_date.gte.${date_from},effective_date.not.is.null`);
    } else if (date_to) {
      query = query.or(`specific_date.lte.${date_to},effective_date.lte.${date_to}`);
    }

    const { data, error } = await query.order('created_at', { ascending: false });
    if (error) return mapSupabaseError(c, error, 'Gagal memuat jadwal shift karyawan');
    return ok(c, data ?? []);
  });

  router.post('/default', requireRole('super_admin', 'branch_admin'), async (c) => {
    const parsed = await parseBody(c, EmployeeShiftDefaultSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');
    const { employee_id, shift_id, effective_date } = parsed.data;

    const [{ data: emp }, { data: shift }] = await Promise.all([
      supabaseService.from('users_profile').select('id, region_id').eq('id', employee_id).maybeSingle(),
      supabaseService.from('shifts').select('id, region_id').eq('id', shift_id).maybeSingle(),
    ]);

    if (!emp) return fail(c, 404, 'NOT_FOUND', 'Karyawan tidak ditemukan');
    if (!shift) return fail(c, 404, 'NOT_FOUND', 'Shift tidak ditemukan');

    const scope = regionScope(auth, emp.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);
    if (emp.region_id !== shift.region_id) {
      return fail(c, 400, 'VALIDATION_ERROR', 'Shift harus berasal dari wilayah karyawan');
    }

    const { data: existing } = await supabaseService
      .from('employee_shifts')
      .select('id')
      .eq('employee_id', employee_id)
      .eq('effective_date', effective_date)
      .maybeSingle();

    const result = existing
      ? await supabaseUser
          .from('employee_shifts')
          .update({ shift_id, is_off_day: false })
          .eq('id', existing.id)
          .select()
          .single()
      : await supabaseUser
          .from('employee_shifts')
          .insert({ employee_id, shift_id, effective_date, specific_date: null, is_off_day: false })
          .select()
          .single();

    if (result.error) return mapSupabaseError(c, result.error, 'Gagal menyimpan shift default');
    return ok(c, result.data, existing ? 200 : 201);
  });

  router.post('/override', requireRole('super_admin', 'branch_admin'), async (c) => {
    const parsed = await parseBody(c, EmployeeShiftOverrideSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');
    const { employee_id, specific_date, shift_id, is_off_day } = parsed.data;

    const { data: emp } = await supabaseService
      .from('users_profile')
      .select('id, region_id')
      .eq('id', employee_id)
      .maybeSingle();
    if (!emp) return fail(c, 404, 'NOT_FOUND', 'Karyawan tidak ditemukan');

    const scope = regionScope(auth, emp.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

    if (!is_off_day && shift_id) {
      const { data: shift } = await supabaseService
        .from('shifts')
        .select('id, region_id')
        .eq('id', shift_id)
        .maybeSingle();
      if (!shift) return fail(c, 404, 'NOT_FOUND', 'Shift tidak ditemukan');
      if (shift.region_id !== emp.region_id) {
        return fail(c, 400, 'VALIDATION_ERROR', 'Shift harus berasal dari wilayah karyawan');
      }
    }

    const resolvedShiftId = is_off_day ? null : shift_id;
    const { data: existing } = await supabaseService
      .from('employee_shifts')
      .select('id')
      .eq('employee_id', employee_id)
      .eq('specific_date', specific_date)
      .maybeSingle();

    const result = existing
      ? await supabaseUser
          .from('employee_shifts')
          .update({ shift_id: resolvedShiftId, is_off_day })
          .eq('id', existing.id)
          .select()
          .single()
      : await supabaseUser
          .from('employee_shifts')
          .insert({
            employee_id,
            shift_id: resolvedShiftId,
            effective_date: null,
            specific_date,
            is_off_day,
          })
          .select()
          .single();

    if (result.error) return mapSupabaseError(c, result.error, 'Gagal menyimpan override shift');
    return ok(c, result.data, existing ? 200 : 201);
  });

  router.post('/bulk', requireRole('super_admin', 'branch_admin'), async (c) => {
    const parsed = await parseBody(c, BulkShiftAssignmentSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');
    const { employee_ids, shift_id, effective_date } = parsed.data;

    const { data: shift } = await supabaseService
      .from('shifts')
      .select('id, region_id')
      .eq('id', shift_id)
      .maybeSingle();
    if (!shift) return fail(c, 404, 'NOT_FOUND', 'Shift tidak ditemukan');

    const scope = regionScope(auth, shift.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

    const { data: employees, error: empErr } = await supabaseService
      .from('users_profile')
      .select('id, region_id')
      .in('id', employee_ids);

    if (empErr) return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memverifikasi data karyawan');

    const empMap = new Map((employees ?? []).map((e) => [e.id, e]));
    for (const empId of employee_ids) {
      const emp = empMap.get(empId);
      if (!emp) {
        return fail(c, 404, 'NOT_FOUND', `Karyawan ${empId} tidak ditemukan`);
      }
      if (emp.region_id !== shift.region_id) {
        return fail(c, 400, 'VALIDATION_ERROR', 'Semua karyawan harus berada di wilayah yang sama dengan shift');
      }
    }

    const { data: existingRows } = await supabaseService
      .from('employee_shifts')
      .select('id, employee_id')
      .in('employee_id', employee_ids)
      .eq('effective_date', effective_date);

    const existingByEmp = new Map((existingRows ?? []).map((r) => [r.employee_id, r.id]));
    const toInsert: Array<{
      employee_id: string;
      shift_id: string;
      effective_date: string;
      specific_date: null;
      is_off_day: false;
    }> = [];
    const updatedIds: string[] = [];

    for (const empId of employee_ids) {
      const existingId = existingByEmp.get(empId);
      if (existingId) {
        updatedIds.push(existingId);
      } else {
        toInsert.push({
          employee_id: empId,
          shift_id,
          effective_date,
          specific_date: null,
          is_off_day: false,
        });
      }
    }

    if (updatedIds.length > 0) {
      const { error: updErr } = await supabaseUser
        .from('employee_shifts')
        .update({ shift_id, is_off_day: false })
        .in('id', updatedIds);
      if (updErr) return mapSupabaseError(c, updErr, 'Gagal memperbarui shift massal');
    }

    if (toInsert.length > 0) {
      const { error: insErr } = await supabaseUser.from('employee_shifts').insert(toInsert);
      if (insErr) return mapSupabaseError(c, insErr, 'Gagal menetapkan shift massal');
    }

    return ok(c, { assigned_count: employee_ids.length, effective_date, shift_id });
  });

  router.delete('/:id', requireRole('super_admin', 'branch_admin'), async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');

    const { data: existing } = await supabaseService
      .from('employee_shifts')
      .select('id, employee_id')
      .eq('id', idParam.id)
      .maybeSingle();

    if (!existing) return fail(c, 404, 'NOT_FOUND', 'Jadwal shift tidak ditemukan');

    if (auth.profile.role === 'branch_admin') {
      const { data: emp } = await supabaseService
        .from('users_profile')
        .select('region_id')
        .eq('id', existing.employee_id)
        .maybeSingle();
      if (!emp || emp.region_id !== auth.profile.region_id) {
        return fail(c, 403, 'FORBIDDEN', 'Anda tidak berhak menghapus jadwal shift wilayah lain');
      }
    }

    const { error } = await supabaseUser.from('employee_shifts').delete().eq('id', idParam.id);
    if (error) return mapSupabaseError(c, error, 'Gagal menghapus jadwal shift');
    return ok(c, { deleted: true, id: idParam.id });
  });

  return router;
}
