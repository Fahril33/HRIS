import { Hono } from 'hono';
import { z } from 'zod';
import {
  EssListQuerySchema,
  EssRequestCreateSchema,
  EssReviewSchema,
  PaginationQuerySchema,
  UuidSchema,
  buildPaginationMeta,
} from '@hris/shared';
import {
  fail,
  mapSupabaseError,
  ok,
  paginateRange,
  parseBody,
  parseQuery,
  parseUuidParam,
} from '../lib/http';
import { regionScope, requireAuth, requireRole } from '../middleware/auth';
import type { AppBindings } from '../types/hono';

const ESS_SELECT =
  '*, employee:users_profile!ess_requests_employee_id_fkey(id, employee_code, full_name, position)';

export function createEssRoutes() {
  const router = new Hono<AppBindings>();
  router.use('*', requireAuth());

  router.get('/', async (c) => {
    const pageQ = parseQuery(c, PaginationQuerySchema);
    if (!pageQ.ok) return pageQ.response;

    const filterQ = parseQuery(c, EssListQuerySchema);
    if (!filterQ.ok) return filterQ.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const { page, page_size, sort_dir } = pageQ.data;
    const { region_id, employee_id, type, status, date_from, date_to } = filterQ.data;
    const { from, to } = paginateRange(page, page_size);

    let query = supabaseUser
      .from('ess_requests')
      .select(ESS_SELECT, { count: 'exact' });

    if (auth.profile.role === 'employee') {
      query = query.eq('employee_id', auth.userId);
    } else {
      const scope = regionScope(auth, region_id);
      if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);
      if (scope.regionId) query = query.eq('region_id', scope.regionId);
      if (employee_id) query = query.eq('employee_id', employee_id);
    }

    if (type) query = query.eq('type', type);
    if (status) query = query.eq('status', status);
    if (date_from) query = query.gte('end_date', date_from);
    if (date_to) query = query.lte('start_date', date_to);

    const ascending = c.req.query('sort_dir') !== undefined ? sort_dir === 'asc' : false;
    const { data, error, count } = await query
      .order('created_at', { ascending })
      .range(from, to);

    if (error) return mapSupabaseError(c, error, 'Gagal memuat pengajuan ESS');
    return ok(c, data ?? [], 200, buildPaginationMeta(page, page_size, count ?? 0));
  });

  router.get('/balance', async (c) => {
    const q = parseQuery(
      c,
      z.object({
        employee_id: UuidSchema.optional(),
        year: z.coerce.number().int().min(2020).max(2100).optional(),
      }),
    );
    if (!q.ok) return q.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const targetEmployeeId = q.data.employee_id ?? auth.userId;

    if (targetEmployeeId !== auth.userId && auth.profile.role === 'employee') {
      return fail(c, 403, 'FORBIDDEN', 'Anda hanya dapat melihat sisa cuti sendiri');
    }

    const { data, error } = await supabaseUser.rpc('get_leave_balance', {
      p_employee_id: targetEmployeeId,
      p_year: q.data.year ?? null,
    });

    if (error) return mapSupabaseError(c, error, 'Gagal memuat saldo cuti');
    return ok(c, data);
  });

  router.post('/', async (c) => {
    const parsed = await parseBody(c, EssRequestCreateSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    if (!auth.profile.region_id) {
      return fail(c, 400, 'BAD_REQUEST', 'Akun Anda belum terikat ke wilayah operasional');
    }

    const supabaseUser = c.get('supabaseUser');
    const body = parsed.data;

    const { data, error } = await supabaseUser
      .from('ess_requests')
      .insert({
        employee_id: auth.userId,
        region_id: auth.profile.region_id,
        type: body.type,
        start_date: body.start_date,
        end_date: body.end_date,
        start_time: body.start_time ?? null,
        end_time: body.end_time ?? null,
        total_hours: body.total_hours,
        reason: body.reason,
        attachment_path: body.attachment_path ?? null,
        status: 'pending',
      })
      .select(ESS_SELECT)
      .single();

    if (error) return mapSupabaseError(c, error, 'Gagal mengirim pengajuan ESS');
    return ok(c, data, 201);
  });

  router.patch('/:id/review', requireRole('super_admin', 'branch_admin'), async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const parsed = await parseBody(c, EssReviewSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');

    const { data: existing, error: fetchErr } = await supabaseService
      .from('ess_requests')
      .select('id, region_id, status')
      .eq('id', idParam.id)
      .maybeSingle();

    if (fetchErr) return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memuat data pengajuan ESS');
    if (!existing) return fail(c, 404, 'NOT_FOUND', 'Pengajuan ESS tidak ditemukan');

    const scope = regionScope(auth, existing.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

    if (existing.status !== 'pending') {
      return fail(c, 409, 'CONFLICT', 'Pengajuan yang sudah diproses tidak dapat diubah');
    }

    const { data, error } = await supabaseUser
      .from('ess_requests')
      .update({
        status: parsed.data.status,
        review_notes: parsed.data.review_notes ?? null,
        reviewed_by: auth.userId,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', idParam.id)
      .select(ESS_SELECT)
      .single();

    if (error) return mapSupabaseError(c, error, 'Gagal memproses persetujuan ESS');
    return ok(c, data);
  });

  router.patch('/:id/cancel', async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');

    const { data: existing, error: fetchErr } = await supabaseService
      .from('ess_requests')
      .select('id, employee_id, status')
      .eq('id', idParam.id)
      .maybeSingle();

    if (fetchErr) return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memuat data pengajuan ESS');
    if (!existing) return fail(c, 404, 'NOT_FOUND', 'Pengajuan ESS tidak ditemukan');

    if (existing.employee_id !== auth.userId) {
      return fail(c, 403, 'FORBIDDEN', 'Anda hanya dapat membatalkan pengajuan milik sendiri');
    }
    if (existing.status !== 'pending') {
      return fail(c, 409, 'CONFLICT', 'Hanya pengajuan berstatus menunggu yang dapat dibatalkan');
    }

    const { data, error } = await supabaseUser
      .from('ess_requests')
      .update({ status: 'cancelled' })
      .eq('id', idParam.id)
      .select(ESS_SELECT)
      .single();

    if (error) return mapSupabaseError(c, error, 'Gagal membatalkan pengajuan ESS');
    return ok(c, data);
  });

  return router;
}
