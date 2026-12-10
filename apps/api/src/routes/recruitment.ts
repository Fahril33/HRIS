import { Hono } from 'hono';
import { z } from 'zod';
import {
  APPLICANT_STAGES,
  ApplicantPublicCreateSchema,
  ApplicantStageUpdateSchema,
  CV_MAX_BYTES,
  CV_MIME_TYPES,
  ConvertApplicantSchema,
  JOB_POSTING_STATUSES,
  JobPostingCreateSchema,
  JobPostingUpdateSchema,
  PaginationQuerySchema,
  STORAGE_BUCKETS,
  SignedUploadRequestSchema,
  UuidSchema,
  buildCvPath,
  buildInternalEmail,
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
  sanitizeSearchTerm,
} from '../lib/http';
import { generateTemporaryPassword, getTodayLocal } from '../lib/timezone';
import { regionScope, requireAuth, requireRole } from '../middleware/auth';
import type { AppBindings } from '../types/hono';

const ALLOWED_CV_MIME_SET = new Set<string>(CV_MIME_TYPES);

export function createRecruitmentRoutes() {
  const router = new Hono<AppBindings>();

  // ---------------------------------------------------------------------------
  // Public routes (no authentication required)
  // ---------------------------------------------------------------------------
  router.get('/public/jobs', async (c) => {
    const q = parseQuery(
      c,
      z.object({
        region_id: UuidSchema.optional(),
      }),
    );
    if (!q.ok) return q.response;

    const env = c.get('env');
    const serviceClient = c.get('clients').createServiceClient(env);

    let jobsQuery = serviceClient
      .from('job_postings')
      .select(
        'id, region_id, title, description, requirements, quota, status, closes_at, created_at, region:regions(id, code, name, timezone, is_active)',
      )
      .eq('status', 'open')
      .order('created_at', { ascending: false });

    if (q.data.region_id) {
      jobsQuery = jobsQuery.eq('region_id', q.data.region_id);
    }

    const { data: jobs, error: jobsErr } = await jobsQuery;
    if (jobsErr) {
      return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memuat daftar lowongan');
    }

    const openJobs = (jobs ?? []).filter((job) => {
      const reg = job.region as unknown as {
        id: string;
        code: string;
        name: string;
        timezone: string;
        is_active: boolean;
      } | null;
      if (!reg || !reg.is_active) return false;
      if (job.closes_at) {
        const localToday = getTodayLocal(reg.timezone);
        if (localToday > job.closes_at) return false;
      }
      return true;
    });

    const regionsMap = new Map<string, { id: string; code: string; name: string; timezone: string }>();
    for (const job of openJobs) {
      const reg = job.region as unknown as {
        id: string;
        code: string;
        name: string;
        timezone: string;
      };
      if (reg && !regionsMap.has(reg.id)) {
        regionsMap.set(reg.id, {
          id: reg.id,
          code: reg.code,
          name: reg.name,
          timezone: reg.timezone,
        });
      }
    }

    return ok(c, {
      jobs: openJobs,
      regions: Array.from(regionsMap.values()),
    });
  });

  router.post('/public/cv-upload-url', async (c) => {
    const parsed = await parseBody(c, SignedUploadRequestSchema);
    if (!parsed.ok) return parsed.response;

    const { file_name, content_type, size } = parsed.data;
    if (!ALLOWED_CV_MIME_SET.has(content_type)) {
      return fail(c, 400, 'VALIDATION_ERROR', 'CV harus berformat PDF atau JPG');
    }
    if (size > CV_MAX_BYTES) {
      return fail(c, 400, 'VALIDATION_ERROR', 'Ukuran CV maksimal 2 MB');
    }

    const env = c.get('env');
    const serviceClient = c.get('clients').createServiceClient(env);
    const path = buildCvPath(file_name);

    const { data, error } = await serviceClient.storage
      .from(STORAGE_BUCKETS.recruitmentCvs)
      .createSignedUploadUrl(path);

    if (error || !data) {
      return fail(c, 400, 'BAD_REQUEST', error?.message ?? 'Gagal membuat URL unggah CV');
    }

    return ok(c, {
      path,
      signed_url: data.signedUrl,
      token: data.token,
    });
  });

  router.post('/public/apply', async (c) => {
    const parsed = await parseBody(c, ApplicantPublicCreateSchema);
    if (!parsed.ok) return parsed.response;

    const env = c.get('env');
    const serviceClient = c.get('clients').createServiceClient(env);
    const body = parsed.data;

    const { data: posting, error: postErr } = await serviceClient
      .from('job_postings')
      .select('id, region_id, status, closes_at, region:regions(timezone, is_active)')
      .eq('id', body.job_posting_id)
      .maybeSingle();

    if (postErr) {
      return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memverifikasi lowongan');
    }
    const reg = posting?.region as unknown as { timezone: string; is_active: boolean } | null;
    if (!posting || posting.status !== 'open' || !reg?.is_active) {
      return fail(c, 404, 'NOT_FOUND', 'Lowongan sudah ditutup atau tidak ditemukan');
    }
    if (posting.closes_at && getTodayLocal(reg.timezone) > posting.closes_at) {
      return fail(c, 404, 'NOT_FOUND', 'Lowongan sudah ditutup atau tidak ditemukan');
    }

    const { data: created, error: insErr } = await serviceClient
      .from('applicants')
      .insert({
        job_posting_id: body.job_posting_id,
        region_id: posting.region_id,
        full_name: body.full_name,
        nik: body.nik,
        email: body.email ?? null,
        phone: body.phone,
        education: body.education ?? null,
        cv_path: body.cv_path,
        stage: 'applied',
        notes: null,
        converted_employee_id: null,
      })
      .select('id, job_posting_id, region_id, stage, created_at')
      .single();

    if (insErr) {
      return mapSupabaseError(c, insErr, 'Gagal mengirim lamaran');
    }

    return ok(c, created, 201);
  });

  // ---------------------------------------------------------------------------
  // Admin routes (super_admin & branch_admin)
  // ---------------------------------------------------------------------------
  router.get('/jobs', requireAuth(), requireRole('super_admin', 'branch_admin'), async (c) => {
    const pageQ = parseQuery(c, PaginationQuerySchema);
    if (!pageQ.ok) return pageQ.response;

    const filterQ = parseQuery(
      c,
      z.object({
        region_id: UuidSchema.optional(),
        status: z.enum(JOB_POSTING_STATUSES).optional(),
      }),
    );
    if (!filterQ.ok) return filterQ.response;

    const auth = c.get('auth');
    const scope = regionScope(auth, filterQ.data.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

    const supabaseUser = c.get('supabaseUser');
    const { page, page_size, search } = pageQ.data;
    const { from, to } = paginateRange(page, page_size);

    let query = supabaseUser
      .from('job_postings')
      .select('*, region:regions(id, code, name, timezone)', { count: 'exact' });

    if (scope.regionId) query = query.eq('region_id', scope.regionId);
    if (filterQ.data.status) query = query.eq('status', filterQ.data.status);
    if (search) {
      const clean = sanitizeSearchTerm(search);
      if (clean) query = query.or(`title.ilike.%${clean}%,description.ilike.%${clean}%`);
    }

    const { data, error, count } = await query
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) return mapSupabaseError(c, error, 'Gagal memuat daftar lowongan');
    return ok(c, data ?? [], 200, buildPaginationMeta(page, page_size, count ?? 0));
  });

  router.post('/jobs', requireAuth(), requireRole('super_admin', 'branch_admin'), async (c) => {
    const parsed = await parseBody(c, JobPostingCreateSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const scope = regionScope(auth, parsed.data.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

    const supabaseUser = c.get('supabaseUser');
    const { data, error } = await supabaseUser
      .from('job_postings')
      .insert(parsed.data)
      .select()
      .single();

    if (error) return mapSupabaseError(c, error, 'Gagal membuat lowongan');
    return ok(c, data, 201);
  });

  router.patch('/jobs/:id', requireAuth(), requireRole('super_admin', 'branch_admin'), async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const parsed = await parseBody(c, JobPostingUpdateSchema);
    if (!parsed.ok) return parsed.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');

    const { data: existing } = await supabaseService
      .from('job_postings')
      .select('id, region_id')
      .eq('id', idParam.id)
      .maybeSingle();

    if (!existing) return fail(c, 404, 'NOT_FOUND', 'Lowongan tidak ditemukan');

    const currentScope = regionScope(auth, existing.region_id);
    if (!currentScope.ok) return fail(c, 403, 'FORBIDDEN', currentScope.message);

    if (parsed.data.region_id !== undefined) {
      const nextScope = regionScope(auth, parsed.data.region_id);
      if (!nextScope.ok) return fail(c, 403, 'FORBIDDEN', nextScope.message);
    }

    const { data, error } = await supabaseUser
      .from('job_postings')
      .update(parsed.data)
      .eq('id', idParam.id)
      .select()
      .single();

    if (error) return mapSupabaseError(c, error, 'Gagal memperbarui lowongan');
    return ok(c, data);
  });

  router.delete('/jobs/:id', requireAuth(), requireRole('super_admin', 'branch_admin'), async (c) => {
    const idParam = parseUuidParam(c);
    if (!idParam.ok) return idParam.response;

    const auth = c.get('auth');
    const supabaseUser = c.get('supabaseUser');
    const supabaseService = c.get('supabaseService');

    const { data: existing } = await supabaseService
      .from('job_postings')
      .select('id, region_id')
      .eq('id', idParam.id)
      .maybeSingle();

    if (!existing) return fail(c, 404, 'NOT_FOUND', 'Lowongan tidak ditemukan');
    const scope = regionScope(auth, existing.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

    const { error } = await supabaseUser.from('job_postings').delete().eq('id', idParam.id);
    if (error) return mapSupabaseError(c, error, 'Gagal menghapus lowongan');
    return ok(c, { deleted: true, id: idParam.id });
  });

  router.get('/applicants', requireAuth(), requireRole('super_admin', 'branch_admin'), async (c) => {
    const pageQ = parseQuery(c, PaginationQuerySchema);
    if (!pageQ.ok) return pageQ.response;

    const filterQ = parseQuery(
      c,
      z.object({
        region_id: UuidSchema.optional(),
        job_posting_id: UuidSchema.optional(),
        stage: z.enum(APPLICANT_STAGES).optional(),
      }),
    );
    if (!filterQ.ok) return filterQ.response;

    const auth = c.get('auth');
    const scope = regionScope(auth, filterQ.data.region_id);
    if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

    const supabaseUser = c.get('supabaseUser');
    const { page, page_size, search } = pageQ.data;
    const { from, to } = paginateRange(page, page_size);

    let query = supabaseUser
      .from('applicants')
      .select('*, job_posting:job_postings(id, title), region:regions(id, code, name)', {
        count: 'exact',
      });

    if (scope.regionId) query = query.eq('region_id', scope.regionId);
    if (filterQ.data.job_posting_id) query = query.eq('job_posting_id', filterQ.data.job_posting_id);
    if (filterQ.data.stage) query = query.eq('stage', filterQ.data.stage);
    if (search) {
      const clean = sanitizeSearchTerm(search);
      if (clean) query = query.or(`full_name.ilike.%${clean}%,nik.ilike.%${clean}%,phone.ilike.%${clean}%`);
    }

    const { data, error, count } = await query
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) return mapSupabaseError(c, error, 'Gagal memuat daftar pelamar');
    return ok(c, data ?? [], 200, buildPaginationMeta(page, page_size, count ?? 0));
  });

  router.patch(
    '/applicants/:id/stage',
    requireAuth(),
    requireRole('super_admin', 'branch_admin'),
    async (c) => {
      const idParam = parseUuidParam(c);
      if (!idParam.ok) return idParam.response;

      const parsed = await parseBody(c, ApplicantStageUpdateSchema);
      if (!parsed.ok) return parsed.response;

      const auth = c.get('auth');
      const supabaseUser = c.get('supabaseUser');
      const supabaseService = c.get('supabaseService');

      const { data: existing } = await supabaseService
        .from('applicants')
        .select('id, region_id')
        .eq('id', idParam.id)
        .maybeSingle();

      if (!existing) return fail(c, 404, 'NOT_FOUND', 'Pelamar tidak ditemukan');
      const scope = regionScope(auth, existing.region_id);
      if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

      const updatePayload: { stage: typeof parsed.data.stage; notes?: string | null } = {
        stage: parsed.data.stage,
      };
      if (parsed.data.notes !== undefined) updatePayload.notes = parsed.data.notes;

      const { data, error } = await supabaseUser
        .from('applicants')
        .update(updatePayload)
        .eq('id', idParam.id)
        .select()
        .single();

      if (error) return mapSupabaseError(c, error, 'Gagal memperbarui tahapan pelamar');
      return ok(c, data);
    },
  );

  router.post(
    '/applicants/:id/convert',
    requireAuth(),
    requireRole('super_admin', 'branch_admin'),
    async (c) => {
      const idParam = parseUuidParam(c);
      if (!idParam.ok) return idParam.response;

      const parsed = await parseBody(c, ConvertApplicantSchema);
      if (!parsed.ok) return parsed.response;

      const auth = c.get('auth');
      const env = c.get('env');
      const supabaseUser = c.get('supabaseUser');
      const supabaseService = c.get('supabaseService');
      const body = parsed.data;

      const { data: applicant, error: appErr } = await supabaseService
        .from('applicants')
        .select('*')
        .eq('id', idParam.id)
        .maybeSingle();

      if (appErr) return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memuat data pelamar');
      if (!applicant) return fail(c, 404, 'NOT_FOUND', 'Pelamar tidak ditemukan');

      const scope = regionScope(auth, applicant.region_id);
      if (!scope.ok) return fail(c, 403, 'FORBIDDEN', scope.message);

      if (applicant.converted_employee_id) {
        return fail(c, 409, 'CONFLICT', 'Pelamar sudah dikonversi menjadi karyawan');
      }
      if (applicant.stage === 'rejected') {
        return fail(c, 400, 'BAD_REQUEST', 'Pelamar yang ditolak tidak dapat dikonversi');
      }
      if (body.contract_start && body.contract_end && body.contract_end < body.contract_start) {
        return fail(c, 400, 'VALIDATION_ERROR', 'Akhir kontrak harus >= awal kontrak');
      }

      if (body.work_location_id) {
        const { data: loc } = await supabaseService
          .from('work_locations')
          .select('id, region_id')
          .eq('id', body.work_location_id)
          .maybeSingle();
        if (!loc || loc.region_id !== applicant.region_id) {
          return fail(
            c,
            400,
            'VALIDATION_ERROR',
            'Titik penempatan harus berada di wilayah yang sama dengan pelamar',
          );
        }
      }

      const authEmail =
        applicant.email && applicant.email.length > 0
          ? applicant.email.toLowerCase()
          : buildInternalEmail(body.employee_code, env.EMPLOYEE_EMAIL_DOMAIN);
      const password = body.password ?? generateTemporaryPassword();

      const { data: authCreated, error: authErr } = await supabaseService.auth.admin.createUser({
        email: authEmail,
        password,
        email_confirm: true,
        user_metadata: {
          employee_code: body.employee_code,
          full_name: applicant.full_name,
        },
      });

      if (authErr || !authCreated.user) {
        const status = authErr?.message?.toLowerCase().includes('already') ? 409 : 400;
        return fail(
          c,
          status,
          status === 409 ? 'CONFLICT' : 'BAD_REQUEST',
          authErr?.message ?? 'Gagal membuat akun karyawan baru',
        );
      }

      const newUserId = authCreated.user.id;
      const { data: employee, error: empErr } = await supabaseUser
        .from('users_profile')
        .insert({
          id: newUserId,
          employee_code: body.employee_code,
          full_name: applicant.full_name,
          email: applicant.email ?? null,
          auth_email: authEmail,
          phone: applicant.phone,
          role: 'employee',
          region_id: applicant.region_id,
          work_location_id: body.work_location_id ?? null,
          position: body.position ?? null,
          base_salary: body.base_salary ?? null,
          contract_start: body.contract_start ?? null,
          contract_end: body.contract_end ?? null,
          is_active: true,
        })
        .select()
        .single();

      if (empErr || !employee) {
        await supabaseService.auth.admin.deleteUser(newUserId);
        return mapSupabaseError(c, empErr ?? {}, 'Gagal menyimpan profil karyawan');
      }

      const { data: updatedApplicant, error: updErr } = await supabaseUser
        .from('applicants')
        .update({
          converted_employee_id: newUserId,
          stage: 'accepted',
        })
        .eq('id', applicant.id)
        .select()
        .single();

      if (updErr) {
        await supabaseService.from('users_profile').delete().eq('id', newUserId);
        await supabaseService.auth.admin.deleteUser(newUserId);
        return mapSupabaseError(c, updErr, 'Gagal memperbarui status konversi pelamar');
      }

      return ok(
        c,
        {
          employee,
          applicant: updatedApplicant,
          ...(body.password ? {} : { generated_password: password }),
        },
        201,
      );
    },
  );

  return router;
}
