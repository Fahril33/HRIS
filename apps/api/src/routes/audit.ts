import { Hono } from 'hono';
import {
  AuditLogQuerySchema,
  PaginationQuerySchema,
  buildPaginationMeta,
} from '@hris/shared';
import { mapSupabaseError, ok, paginateRange, parseQuery, sanitizeSearchTerm } from '../lib/http';
import { requireAuth, requireRole } from '../middleware/auth';
import type { AppBindings } from '../types/hono';

export function createAuditRoutes() {
  const router = new Hono<AppBindings>();

  router.use('*', requireAuth(), requireRole('super_admin'));

  router.get('/', async (c) => {
    const pageQ = parseQuery(c, PaginationQuerySchema);
    if (!pageQ.ok) return pageQ.response;

    const filterQ = parseQuery(c, AuditLogQuerySchema);
    if (!filterQ.ok) return filterQ.response;

    const supabaseUser = c.get('supabaseUser');
    const { page, page_size, search, sort_dir } = pageQ.data;
    const { region_id, actor_id, table_name, action, date_from, date_to } = filterQ.data;
    const { from, to } = paginateRange(page, page_size);

    let query = supabaseUser
      .from('audit_logs')
      .select('*', { count: 'exact' });

    if (region_id) query = query.eq('region_id', region_id);
    if (actor_id) query = query.eq('actor_id', actor_id);
    if (table_name) query = query.eq('table_name', table_name);
    if (action) query = query.eq('action', action);
    if (date_from) query = query.gte('created_at', `${date_from}T00:00:00Z`);
    if (date_to) query = query.lte('created_at', `${date_to}T23:59:59.999Z`);
    if (search) {
      const clean = sanitizeSearchTerm(search);
      if (clean) {
        query = query.or(
          `table_name.ilike.%${clean}%,action.ilike.%${clean}%,record_id.ilike.%${clean}%`,
        );
      }
    }

    const ascending = sort_dir === 'asc' && c.req.query('sort_dir') !== undefined;
    const { data, error, count } = await query
      .order('created_at', { ascending })
      .range(from, to);

    if (error) {
      return mapSupabaseError(c, error, 'Gagal memuat audit log');
    }

    return ok(c, data ?? [], 200, buildPaginationMeta(page, page_size, count ?? 0));
  });

  return router;
}
