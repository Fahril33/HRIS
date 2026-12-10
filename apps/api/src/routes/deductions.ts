import { Hono } from 'hono';
import { z } from 'zod';
import {
  DEDUCTION_CALC_TYPES,
  DEDUCTION_CATEGORIES,
  DEDUCTION_STATUSES,
  DeductionAdjustmentSchema,
  DeductionRuleCreateSchema,
  DeductionRuleUpdateSchema,
  FinalizeDeductionsSchema,
  GenerateDeductionsSchema,
  PaginationQuerySchema,
  UuidSchema,
  buildPaginationMeta,
  type Attendance,
  type DeductionRule,
} from '@hris/shared';
import { calculateEmployeeDeduction } from '../lib/deduction-calc';
import {
  fail,
  mapSupabaseError,
  ok,
  paginateRange,
  parseBody,
  parseQuery,
  parseUuidParam,
} from '../lib/http';
import { getDaysInMonth } from '../lib/timezone';
import { regionScope, requireAuth, requireRole } from '../middleware/auth';
import type { AppBindings } from '../types/hono';

const MONTHLY_DEDUCTION_SELECT =
  '*, employee:users_profile!monthly_deductions_employee_id_fkey(id, employee_code, full_name, position, base_salary), region:regions(id, code, name)';

export function createDeductionRoutes() {
  const router = new Hono<AppBindings>();
  router.use('*', requireAuth());

  router.get('/rules', requireRole('super_admin', 'branch_admin'), async (c) => {
    const q = parseQuery(
      c,
      z.object({
        region_id: UuidSchema.optional(),
        category: z.enum(DEDUCTION_CATEGORIES).optional(),
        is_active: z
          .enum(['true', 'false'])
          .transform((v) => v === 'true')
          .optional(),
      }),
    );
    if (!q.ok) return q.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const { region_id, category, is_active } = q.data;

    let query = supabaseUser
      .from('deduction_rules')
      .select('*, region:regions(id, code, name)');

    if (auth.profile.role === 'branch_admin') {
      if (region_id && region_id !== auth.profile.region_id) {
        return fail(c, 403, 'FORBIDDEN', 'Anda tidak berhak melihat aturan wilayah lain');
      }
      if (auth.profile.region_id) {
        query = query.or(`region_id.is.null,region_id.eq.${auth.profile.region_id}`);
      } else {
        query = query.is('region_id', null);
      }
    } else if (region_id) {
      query = query.or(`region_id.is.null,region_id.eq.${region_id}`);
    }

    if (category) query = query.eq('category', category);
    if (is_active !== undefined) query = query.eq('is_active', is_active);

    const { data, error } = await query
      .order('category', { ascending: true })
      .order('min_threshold', { ascending: true, nullsFirst: true });

    if (error) return mapSupabaseError(c, error, 'Gagal memuat aturan potongan');
    return ok(c, data ?? []);
  });

  router.post('/rules', requireRole('super_admin'), async (c) => {
    const parsed = await parseBody(c, DeductionRuleCreateSchema);
    if (!parsed.ok) return parsed.response;

    const supabaseUser = c.get('supabaseUser');
    const { data, error } = await supabaseUser
      .from('deduction_rules')
      .insert(parsed.data)
      .select()
      .single();

    if (error) return mapSupabaseError(c, error, 'Gagal membuat aturan potongan');
    return ok(c, data, 201);
  });

  router.patch('/rules/:id', requireRole('super_admin'), async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const parsed = await parseBody(c, DeductionRuleUpdateSchema);
    if (!parsed.ok) return parsed.response;

    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');

    const { data: existing } = await supabaseService
      .from('deduction_rules')
      .select('*')
      .eq('id', idParam.id)
      .maybeSingle();

    if (!existing) return fail(c, 404, 'NOT_FOUND', 'Aturan potongan tidak ditemukan');

    const nextCalcType = parsed.data.calc_type ?? existing.calc_type;
    const nextAmount = parsed.data.amount ?? existing.amount;
    const nextMin =
      parsed.data.min_threshold !== undefined ? parsed.data.min_threshold : existing.min_threshold;
    const nextMax =
      parsed.data.max_threshold !== undefined ? parsed.data.max_threshold : existing.max_threshold;

    if (nextMin != null && nextMax != null && nextMax < nextMin) {
      return fail(c, 400, 'VALIDATION_ERROR', 'Batas atas harus >= batas bawah');
    }
    if (nextCalcType === 'percentage_daily' && nextAmount > 100) {
      return fail(c, 400, 'VALIDATION_ERROR', 'Persentase maksimal 100');
    }

    const { data, error } = await supabaseUser
      .from('deduction_rules')
      .update(parsed.data)
      .eq('id', idParam.id)
      .select()
      .single();

    if (error) return mapSupabaseError(c, error, 'Gagal memperbarui aturan potongan');
    return ok(c, data);
  });

  router.delete('/rules/:id', requireRole('super_admin'), async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const supabaseUser = c.get('supabaseUser');
    const { error } = await supabaseUser.from('deduction_rules').delete().eq('id', idParam.id);
    if (error) return mapSupabaseError(c, error, 'Gagal menghapus aturan potongan');
    return ok(c, { deleted: true, id: idParam.id });
  });

  router.get('/monthly', async (c) => {
    const pageQ = parseQuery(c, PaginationQuerySchema);
    if (!pageQ.ok) return pageQ.response;

    const filterQ = parseQuery(
      c,
      z.object({
        region_id: UuidSchema.optional(),
        employee_id: UuidSchema.optional(),
        period_month: z.coerce.number().int().min(1).max(12).optional(),
        period_year: z.coerce.number().int().min(2020).max(2100).optional(),
        status: z.enum(DEDUCTION_STATUSES).optional(),
      }),
    );
    if (!filterQ.ok) return filterQ.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const { page, page_size } = pageQ.data;
    const { region_id, employee_id, period_month, period_year, status } = filterQ.data;
    const { from, to } = paginateRange(page, page_size);

    let query = supabaseUser
      .from('monthly_deductions')
      .select(MONTHLY_DEDUCTION_SELECT, { count: 'exact' });

    if (auth.profile.role === 'employee') {
      query = query.eq('employee_id', auth.userId).eq('status', 'finalized');
    } else {
      const scope = regionScope(auth, region_id);
      if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);
      if (scope.regionId) query = query.eq('region_id', scope.regionId);
      if (employee_id) query = query.eq('employee_id', employee_id);
      if (status) query = query.eq('status', status);
    }

    if (period_month) query = query.eq('period_month', period_month);
    if (period_year) query = query.eq('period_year', period_year);

    const { data, error, count } = await query
      .order('period_year', { ascending: false })
      .order('period_month', { ascending: false })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) return mapSupabaseError(c, error, 'Gagal memuat potongan bulanan');
    return ok(c, data ?? [], 200, buildPaginationMeta(page, page_size, count ?? 0));
  });

  router.post('/generate', requireRole('super_admin', 'branch_admin'), async (c) => {
    const parsed = await parseBody(c, GenerateDeductionsSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const scope = regionScope(auth, parsed.data.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');
    const { period_month, period_year } = parsed.data;

    let regionQuery = supabaseService.from('regions').select('id, work_days').eq('is_active', true);
    if (scope.regionId) regionQuery = regionQuery.eq('id', scope.regionId);
    const { data: regions, error: regErr } = await regionQuery;

    if (regErr) return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memuat data wilayah');
    const regionList = regions ?? [];
    if (regionList.length === 0) {
      return ok(c, { generated_count: 0, period_month, period_year, rows: [] });
    }

    const regionIds = regionList.map((r) => r.id);
    const workDaysByRegion = new Map(regionList.map((r) => [r.id, r.work_days]));

    // Block regeneration if any record in the target period + region(s) is already finalized.
    const { data: existingMonthly, error: existErr } = await supabaseService
      .from('monthly_deductions')
      .select('id, employee_id, status, manual_adjustment, adjustment_note')
      .eq('period_month', period_month)
      .eq('period_year', period_year)
      .in('region_id', regionIds);

    if (existErr) return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memeriksa status periode potongan');

    if ((existingMonthly ?? []).some((m) => m.status === 'finalized')) {
      return fail(c, 409, 'CONFLICT', 'Periode potongan sudah dikunci (finalized)');
    }

    const existingMap = new Map((existingMonthly ?? []).map((m) => [m.employee_id, m]));
    const monthDates = getDaysInMonth(period_year, period_month);
    const startDate = monthDates[0]!;
    const endDate = monthDates[monthDates.length - 1]!;

    const [
      { data: employees, error: empErr },
      { data: holidays, error: holErr },
      { data: attendances, error: attErr },
      { data: rules, error: ruleErr },
    ] = await Promise.all([
      supabaseService
        .from('users_profile')
        .select('id, region_id, base_salary')
        .eq('is_active', true)
        .eq('role', 'employee')
        .in('region_id', regionIds),
      supabaseService
        .from('holidays')
        .select('region_id, holiday_date')
        .gte('holiday_date', startDate)
        .lte('holiday_date', endDate),
      supabaseService
        .from('attendances')
        .select('employee_id, status, late_minutes, early_leave_minutes')
        .in('region_id', regionIds)
        .gte('attendance_date', startDate)
        .lte('attendance_date', endDate),
      supabaseService
        .from('deduction_rules')
        .select('*')
        .eq('is_active', true),
    ]);

    if (empErr || holErr || attErr || ruleErr) {
      return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memuat data sumber perhitungan potongan');
    }

    const empList = employees ?? [];
    if (empList.length === 0) {
      return ok(c, { generated_count: 0, period_month, period_year, rows: [] });
    }

    const attByEmployee = new Map<
      string,
      Array<Pick<Attendance, 'status' | 'late_minutes' | 'early_leave_minutes'>>
    >();
    for (const att of attendances ?? []) {
      const list = attByEmployee.get(att.employee_id);
      if (list) list.push(att);
      else attByEmployee.set(att.employee_id, [att]);
    }

    const generatedAt = new Date().toISOString();
    const typedRules = (rules ?? []) as DeductionRule[];
    const typedHolidays = holidays ?? [];

    const upsertRows = empList
      .filter((emp): emp is typeof emp & { region_id: string } => emp.region_id !== null)
      .map((emp) => {
        const computed = calculateEmployeeDeduction({
          employeeId: emp.id,
          regionId: emp.region_id,
          baseSalary: emp.base_salary,
          workDays: workDaysByRegion.get(emp.region_id) ?? [1, 2, 3, 4, 5, 6],
          periodYear: period_year,
          periodMonth: period_month,
          holidays: typedHolidays,
          attendances: attByEmployee.get(emp.id) ?? [],
          rules: typedRules,
          generatedAt,
        });

        const prev = existingMap.get(emp.id);
        return {
          employee_id: emp.id,
          region_id: emp.region_id,
          period_month,
          period_year,
          working_days_basis: computed.working_days_basis,
          total_alpha: computed.total_alpha,
          total_late_minutes: computed.total_late_minutes,
          total_early_leave_minutes: computed.total_early_leave_minutes,
          total_no_clock_out: computed.total_no_clock_out,
          total_unpaid_leave: computed.total_unpaid_leave,
          total_deduction_amount: computed.total_deduction_amount,
          breakdown_json: computed.breakdown_json,
          manual_adjustment: prev?.manual_adjustment ?? 0,
          adjustment_note: prev?.adjustment_note ?? null,
          status: 'draft' as const,
        };
      });

    const { data: saved, error: saveErr } = await supabaseUser
      .from('monthly_deductions')
      .upsert(upsertRows, { onConflict: 'employee_id,period_month,period_year' })
      .select(MONTHLY_DEDUCTION_SELECT);

    if (saveErr) return mapSupabaseError(c, saveErr, 'Gagal menyimpan hasil generate potongan');

    return ok(c, {
      generated_count: saved?.length ?? upsertRows.length,
      period_month,
      period_year,
      rows: saved ?? [],
    });
  });

  router.patch('/monthly/:id/adjust', requireRole('super_admin', 'branch_admin'), async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const parsed = await parseBody(c, DeductionAdjustmentSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');

    const { data: existing, error: fetchErr } = await supabaseService
      .from('monthly_deductions')
      .select('id, region_id, status')
      .eq('id', idParam.id)
      .maybeSingle();

    if (fetchErr) return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memuat data potongan');
    if (!existing) return fail(c, 404, 'NOT_FOUND', 'Data potongan bulanan tidak ditemukan');

    const scope = regionScope(auth, existing.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

    if (existing.status === 'finalized') {
      return fail(c, 409, 'CONFLICT', 'Periode potongan sudah dikunci (finalized)');
    }

    const { data, error } = await supabaseUser
      .from('monthly_deductions')
      .update({
        manual_adjustment: parsed.data.manual_adjustment,
        adjustment_note:
          parsed.data.manual_adjustment === 0
            ? parsed.data.adjustment_note ?? null
            : parsed.data.adjustment_note ?? null,
      })
      .eq('id', idParam.id)
      .select(MONTHLY_DEDUCTION_SELECT)
      .single();

    if (error) return mapSupabaseError(c, error, 'Gagal memperbarui penyesuaian manual');
    return ok(c, data);
  });

  router.post('/finalize', requireRole('super_admin'), async (c) => {
    const parsed = await parseBody(c, FinalizeDeductionsSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');
    const { period_month, period_year, region_id } = parsed.data;

    let draftQuery = supabaseService
      .from('monthly_deductions')
      .select('id')
      .eq('period_month', period_month)
      .eq('period_year', period_year)
      .eq('status', 'draft');
    if (region_id) draftQuery = draftQuery.eq('region_id', region_id);

    const { data: drafts, error: draftErr } = await draftQuery;
    if (draftErr) return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memeriksa draft potongan');

    if (!drafts || drafts.length === 0) {
      return fail(c, 404, 'NOT_FOUND', 'Tidak ada draft potongan untuk periode tersebut');
    }

    const nowIso = new Date().toISOString();
    const draftIds = drafts.map((d) => d.id);

    const { data: finalized, error: finErr } = await supabaseUser
      .from('monthly_deductions')
      .update({
        status: 'finalized',
        finalized_by: auth.userId,
        finalized_at: nowIso,
      })
      .in('id', draftIds)
      .select('id');

    if (finErr) return mapSupabaseError(c, finErr, 'Gagal mengunci periode potongan');

    return ok(c, {
      finalized_count: finalized?.length ?? draftIds.length,
      period_month,
      period_year,
    });
  });

  // Unused imports guard for strict TS if needed
  void DEDUCTION_CALC_TYPES;

  return router;
}
