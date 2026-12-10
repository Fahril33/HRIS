import { Hono } from 'hono';
import { SignedUrlRequestSchema, UuidSchema } from '@hris/shared';
import { fail, ok, parseBody } from '../lib/http';
import { requireAuth } from '../middleware/auth';
import type { AppBindings } from '../types/hono';

export function createStorageRoutes() {
  const router = new Hono<AppBindings>();

  router.post('/signed-url', requireAuth(), async (c) => {
    const parsed = await parseBody(c, SignedUrlRequestSchema);
    if (!parsed.ok) return parsed.response;

    const { bucket, path, expires_in } = parsed.data;
    if (path.startsWith('/') || path.includes('..') || path.includes('\\')) {
      return fail(c, 400, 'VALIDATION_ERROR', 'Path file tidak valid');
    }

    const auth = c.get('auth');
    const env = c.get('env');
    const serviceClient = c.get('supabaseService');
    const { role, region_id: adminRegionId } = auth.profile;

    if (bucket === 'attendance-photos' || bucket === 'ess-attachments') {
      const firstSegment = path.split('/')[0];
      const ownerParsed = UuidSchema.safeParse(firstSegment);
      if (!ownerParsed.success) {
        return fail(c, 400, 'VALIDATION_ERROR', 'Format path file tidak valid');
      }
      const ownerId = ownerParsed.data;

      if (role === 'employee') {
        if (ownerId !== auth.userId) {
          return fail(c, 403, 'FORBIDDEN', 'Anda hanya dapat mengakses berkas milik sendiri');
        }
      } else if (role === 'branch_admin') {
        const { data: owner, error: ownerErr } = await serviceClient
          .from('users_profile')
          .select('region_id')
          .eq('id', ownerId)
          .maybeSingle();

        if (ownerErr) {
          return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memverifikasi kepemilikan berkas');
        }
        if (!owner || owner.region_id !== adminRegionId) {
          return fail(c, 403, 'FORBIDDEN', 'Anda tidak berhak mengakses berkas wilayah lain');
        }
      }
    } else if (bucket === 'recruitment-cvs') {
      if (role === 'employee') {
        return fail(c, 403, 'FORBIDDEN', 'Anda tidak memiliki akses untuk mengunduh CV pelamar');
      }
      if (role === 'branch_admin') {
        const { data: applicant, error: appErr } = await serviceClient
          .from('applicants')
          .select('id')
          .eq('cv_path', path)
          .eq('region_id', adminRegionId ?? '')
          .limit(1)
          .maybeSingle();

        if (appErr) {
          return fail(c, 500, 'INTERNAL_ERROR', 'Gagal memverifikasi akses CV');
        }
        if (!applicant) {
          return fail(c, 403, 'FORBIDDEN', 'Anda tidak berhak mengakses CV dari wilayah lain');
        }
      }
    }

    const expiresIn = expires_in ?? env.SIGNED_URL_EXPIRES_SECONDS;
    const { data, error } = await serviceClient.storage
      .from(bucket)
      .createSignedUrl(path, expiresIn);

    if (error || !data) {
      return fail(c, 400, 'BAD_REQUEST', error?.message ?? 'Gagal membuat signed URL');
    }

    return ok(c, {
      signed_url: data.signedUrl,
      expires_in: expiresIn,
    });
  });

  return router;
}
