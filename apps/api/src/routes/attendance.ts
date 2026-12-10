import { Hono } from 'hono';
import { z } from 'zod';
import {
  AttendanceCorrectionSchema,
  AttendanceListQuerySchema,
  ClockInPayloadSchema,
  ClockOutPayloadSchema,
  DEFAULT_TIMEZONE,
  IsoDateSchema,
  PaginationQuerySchema,
  UuidSchema,
  buildPaginationMeta,
  type DashboardKpi,
  type TableUpdate,
} from '@hris/shared';
import {
  fail,
  mapSupabaseError,
  ok,
  paginateRange,
  parseBody,
  parseQuery,
} from '../lib/http';
import { addDays, getTodayLocal, localDateTimeToUtcIso } from '../lib/timezone';
import { regionScope, requireAuth, requireRole } from '../middleware/auth';
import type { AppBindings } from '../types/hono';

const ATTENDANCE_SELECT =
  '*, employee:users_profile!attendances_employee_id_fkey(id, employee_code, full_name, position), work_location:work_locations(id, name), shift:shifts(id, name, start_time, end_time, is_overnight)';

export function createAttendanceRoutes() {
  const router = new Hono<AppBindings>();
  router.use('*', requireAuth());

  router.get('/', async (c) => {
    const pageQ = parseQuery(c, PaginationQuerySchema);
    if (!pageQ.ok) return pageQ.response;

    const filterQ = parseQuery(c, AttendanceListQuerySchema);
    if (!filterQ.ok) return filterQ.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const { page, page_size, sort_dir } = pageQ.data;
    const { region_id, work_location_id, employee_id, date_from, date_to, status } = filterQ.data;
    const { from, to } = paginateRange(page, page_size);

    let query = supabaseUser
      .from('attendances')
      .select(ATTENDANCE_SELECT, { count: 'exact' });

    if (auth.profile.role === 'employee') {
      query = query.eq('employee_id', auth.userId);
    } else {
      const scope = regionScope(auth, region_id);
      if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);
      if (scope.regionId) query = query.eq('region_id', scope.regionId);
      if (employee_id) query = query.eq('employee_id', employee_id);
    }

    if (work_location_id) query = query.eq('work_location_id', work_location_id);
    if (date_from) query = query.gte('attendance_date', date_from);
    if (date_to) query = query.lte('attendance_date', date_to);
    if (status) query = query.eq('status', status);

    const ascending = c.req.query('sort_dir') !== undefined ? sort_dir === 'asc' : false;
    const { data, error, count } = await query
      .order('attendance_date', { ascending })
      .order('clock_in_at', { ascending: false, nullsFirst: false })
      .range(from, to);

    if (error) return mapSupabaseError(c, error, 'Gagal memuat data absensi');
    return ok(c, data ?? [], 200, buildPaginationMeta(page, page_size, count ?? 0));
  });

  router.get('/kpi', requireRole('super_admin', 'branch_admin'), async (c) => {
    const q = parseQuery(
      c,
      z.object({
        region_id: UuidSchema.optional(),
        date: IsoDateSchema.optional(),
      }),
    );
    if (!q.ok) return q.response;

    const auth = c.get('auth');
    const scope = regionScope(auth, q.data.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

    const supabaseService = c.get('supabaseService');
    let timeZone: string = DEFAULT_TIMEZONE;
    if (scope.regionId) {
      const { data: reg } = await supabaseService
        .from('regions')
        .select('timezone')
        .eq('id', scope.regionId)
        .maybeSingle();
      if (reg?.timezone) timeZone = reg.timezone;
    }

    const targetDate = q.data.date ?? getTodayLocal(timeZone);

    let empQuery = supabaseService
      .from('users_profile')
      .select('id', { count: 'exact', head: true })
      .eq('is_active', true)
      .eq('role', 'employee');
    if (scope.regionId) empQuery = empQuery.eq('region_id', scope.regionId);

    let attQuery = supabaseService
      .from('attendances')
      .select('status, is_outside_radius')
      .eq('attendance_date', targetDate);
    if (scope.regionId) attQuery = attQuery.eq('region_id', scope.regionId);

    const [{ count: empCount, error: empErr }, { data: attRows, error: attErr }] = await Promise.all([
      empQuery,
      attQuery,
    ]);

    if (empErr || attErr) {
      return fail(c, 500, 'INTERNAL_ERROR', 'Gagal menghitung KPI absensi');
    }

    const totalEmployees = empCount ?? 0;
    let present = 0;
    let late = 0;
    let alpha = 0;
    let onLeave = 0;
    let offOrHoliday = 0;
    let outsideRadius = 0;

    for (const row of attRows ?? []) {
      if (row.is_outside_radius) outsideRadius += 1;

      switch (row.status) {
        case 'present':
        case 'early_leave':
          present += 1;
          break;
        case 'late':
        case 'late_early_leave':
          late += 1;
          break;
        case 'alpha':
        case 'no_clock_out':
          alpha += 1;
          break;
        case 'leave':
        case 'sick':
        case 'permit':
        case 'unpaid_leave':
          onLeave += 1;
          break;
        case 'holiday':
        case 'off':
          offOrHoliday += 1;
          break;
      }
    }

    const accounted = present + late + alpha + onLeave + offOrHoliday;
    const kpi: DashboardKpi = {
      total_employees: totalEmployees,
      present,
      late,
      alpha,
      on_leave: onLeave,
      not_yet_clocked_in: Math.max(0, totalEmployees - accounted),
      outside_radius: outsideRadius,
    };

    return ok(c, kpi);
  });

  router.get('/server-time', async (c) => {
    const q = parseQuery(
      c,
      z.object({
        region_id: UuidSchema.optional(),
      }),
    );
    if (!q.ok) return q.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const targetRegionId = q.data.region_id ?? auth.profile.region_id ?? null;

    const { data, error } = await supabaseUser.rpc('get_server_time', {
      p_region_id: targetRegionId,
    });

    if (error) return mapSupabaseError(c, error, 'Gagal mengambil waktu server');
    return ok(c, data);
  });

  router.post('/clock-in', async (c) => {
    const parsed = await parseBody(c, ClockInPayloadSchema);
    if (!parsed.ok) return parsed.response;

    const supabaseUser = c.get('supabaseUser');
    const { data, error } = await supabaseUser.rpc('submit_clock_in', {
      p_lat: parsed.data.lat,
      p_lng: parsed.data.lng,
      p_accuracy_m: parsed.data.accuracy_m,
      p_photo_path: parsed.data.photo_path,
      p_notes: parsed.data.notes ?? null,
    });

    if (error) return mapSupabaseError(c, error, 'Gagal melakukan absen masuk');
    return ok(c, data, 201);
  });

  router.post('/clock-out', async (c) => {
    const parsed = await parseBody(c, ClockOutPayloadSchema);
    if (!parsed.ok) return parsed.response;

    const supabaseUser = c.get('supabaseUser');
    const { data, error } = await supabaseUser.rpc('submit_clock_out', {
      p_lat: parsed.data.lat,
      p_lng: parsed.data.lng,
      p_accuracy_m: parsed.data.accuracy_m,
      p_photo_path: parsed.data.photo_path,
      p_notes: parsed.data.notes ?? null,
    });

    if (error) return mapSupabaseError(c, error, 'Gagal melakukan absen pulang');
    return ok(c, data);
  });

  router.post('/correction', requireRole('super_admin', 'branch_admin'), async (c) => {
    const parsed = await parseBody(c, AttendanceCorrectionSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');
    const body = parsed.data;

    const { data: employee, error: empErr } = await supabaseService
      .from('users_profile')
      .select('id, region_id, work_location_id')
      .eq('id', body.employee_id)
      .maybeSingle();

    if (empErr) return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memuat profil karyawan');
    if (!employee || !employee.region_id) {
      return fail(c, 404, 'NOT_FOUND', 'Karyawan tidak ditemukan');
    }

    const scope = regionScope(auth, employee.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

    const { data: region } = await supabaseService
      .from('regions')
      .select('timezone')
      .eq('id', employee.region_id)
      .maybeSingle();
    const timeZone = region?.timezone ?? DEFAULT_TIMEZONE;

    const clockInAt =
      body.clock_in_time !== undefined
        ? body.clock_in_time
          ? localDateTimeToUtcIso(body.attendance_date, body.clock_in_time, timeZone)
          : null
        : undefined;

    const clockOutDate = body.clock_out_next_day
      ? addDays(body.attendance_date, 1)
      : body.attendance_date;
    const clockOutAt =
      body.clock_out_time !== undefined
        ? body.clock_out_time
          ? localDateTimeToUtcIso(clockOutDate, body.clock_out_time, timeZone)
          : null
        : undefined;

    if (clockInAt && clockOutAt && clockOutAt < clockInAt) {
      return fail(c, 400, 'VALIDATION_ERROR', 'Jam pulang harus >= jam masuk');
    }

    const existingQuery = body.attendance_id
      ? supabaseService
          .from('attendances')
          .select('id, employee_id, region_id')
          .eq('id', body.attendance_id)
          .maybeSingle()
      : supabaseService
          .from('attendances')
          .select('id, employee_id, region_id')
          .eq('employee_id', body.employee_id)
          .eq('attendance_date', body.attendance_date)
          .maybeSingle();

    const { data: existing, error: existingErr } = await existingQuery;
    if (existingErr) return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memeriksa data absensi');

    const nowIso = new Date().toISOString();

    if (existing) {
      if (existing.employee_id !== body.employee_id) {
        return fail(c, 400, 'VALIDATION_ERROR', 'ID absensi tidak cocok dengan karyawan');
      }
      const existingScope = regionScope(auth, existing.region_id);
      if (!existingScope.ok) return fail(c, 403, 'FORBIDDEN', existingScope.message);

      const updatePayload: TableUpdate<'attendances'> = {
        status: body.status,
        notes: body.notes,
        corrected_by: auth.userId,
        corrected_at: nowIso,
      };
      if (clockInAt !== undefined) updatePayload.clock_in_at = clockInAt;
      if (clockOutAt !== undefined) updatePayload.clock_out_at = clockOutAt;

      const { data: updated, error: updErr } = await supabaseUser
        .from('attendances')
        .update(updatePayload)
        .eq('id', existing.id)
        .select(ATTENDANCE_SELECT)
        .single();

      if (updErr) return mapSupabaseError(c, updErr, 'Gagal melakukan koreksi absensi');
      return ok(c, updated);
    }

    const insertPayload = {
      employee_id: body.employee_id,
      region_id: employee.region_id,
      work_location_id: employee.work_location_id,
      attendance_date: body.attendance_date,
      clock_in_at: clockInAt ?? null,
      clock_out_at: clockOutAt ?? null,
      status: body.status,
      notes: body.notes,
      corrected_by: auth.userId,
      corrected_at: nowIso,
    };

    const { data: inserted, error: insErr } = await supabaseUser
      .from('attendances')
      .insert(insertPayload)
      .select(ATTENDANCE_SELECT)
      .single();

    if (insErr) return mapSupabaseError(c, insErr, 'Gagal menyimpan koreksi absensi');
    return ok(c, inserted, 201);
  });

  return router;
}
