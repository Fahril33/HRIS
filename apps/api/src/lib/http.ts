import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { z } from 'zod';
import {
  RPC_ERROR_CODES,
  RPC_ERROR_MESSAGES,
  UuidSchema,
  type ApiError,
  type ApiErrorCode,
  type ApiSuccess,
  type PaginationMeta,
  type RpcErrorCode,
} from '@hris/shared';

/** Send a standard `{ success: true, data, meta? }` response. */
export function ok<T>(c: Context, data: T, status: ContentfulStatusCode = 200, meta?: PaginationMeta) {
  const body: ApiSuccess<T> = meta ? { success: true, data, meta } : { success: true, data };
  return c.json(body, status);
}

/** Send a standard `{ success: false, error: { code, message, details? } }` response. */
export function fail(
  c: Context,
  status: ContentfulStatusCode,
  code: ApiErrorCode,
  message: string,
  details?: unknown,
) {
  const body: ApiError = {
    success: false,
    error: details !== undefined ? { code, message, details } : { code, message },
  };
  return c.json(body, status);
}

/** Parse and validate JSON body with a Zod schema. */
export async function parseBody<T extends z.ZodTypeAny>(
  c: Context,
  schema: T,
): Promise<{ ok: true; data: z.output<T> } | { ok: false; response: Response }> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return {
      ok: false,
      response: fail(c, 400, 'BAD_REQUEST', 'Body JSON tidak valid'),
    };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: fail(c, 400, 'VALIDATION_ERROR', 'Data input tidak valid', parsed.error.flatten()),
    };
  }
  return { ok: true, data: parsed.data };
}

/** Parse and validate query parameters with a Zod schema. */
export function parseQuery<T extends z.ZodTypeAny>(
  c: Context,
  schema: T,
): { ok: true; data: z.output<T> } | { ok: false; response: Response } {
  const parsed = schema.safeParse(c.req.query());
  if (!parsed.success) {
    return {
      ok: false,
      response: fail(c, 400, 'VALIDATION_ERROR', 'Parameter query tidak valid', parsed.error.flatten()),
    };
  }
  return { ok: true, data: parsed.data };
}

/** Validate a `:id` route param as UUID. */
export function parseUuidParam(
  c: Context,
  paramName = 'id',
): { ok: true; id: string } | { ok: false; response: Response } {
  const parsed = UuidSchema.safeParse(c.req.param(paramName));
  if (!parsed.success) {
    return {
      ok: false,
      response: fail(c, 400, 'VALIDATION_ERROR', `Parameter ${paramName} harus berupa UUID yang valid`),
    };
  }
  return { ok: true, id: parsed.data };
}

interface SupabaseLikeError {
  message?: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
}

const RPC_STATUS_MAP: Partial<Record<RpcErrorCode, ContentfulStatusCode>> = {
  NOT_AUTHENTICATED: 401,
  FORBIDDEN_FIELD_UPDATE: 403,
  PROFILE_INACTIVE: 403,
  PROFILE_NOT_FOUND: 404,
  JOB_POSTING_NOT_OPEN: 404,
  ALREADY_CLOCKED_IN: 409,
  ALREADY_CLOCKED_OUT: 409,
  OVERLAPPING_REQUEST: 409,
  PERIOD_FINALIZED: 409,
};

const RPC_API_CODE_MAP: Partial<Record<RpcErrorCode, ApiErrorCode>> = {
  NOT_AUTHENTICATED: 'UNAUTHORIZED',
  FORBIDDEN_FIELD_UPDATE: 'FORBIDDEN',
  PROFILE_INACTIVE: 'FORBIDDEN',
  PROFILE_NOT_FOUND: 'NOT_FOUND',
  JOB_POSTING_NOT_OPEN: 'NOT_FOUND',
  ALREADY_CLOCKED_IN: 'CONFLICT',
  ALREADY_CLOCKED_OUT: 'CONFLICT',
  OVERLAPPING_REQUEST: 'CONFLICT',
  PERIOD_FINALIZED: 'CONFLICT',
};

/** Translate PostgREST / PostgreSQL RPC errors into structured HTTP responses. */
export function mapSupabaseError(c: Context, err: SupabaseLikeError, fallbackMessage = 'Permintaan gagal diproses') {
  const msg = err.message ?? '';

  for (const rpcCode of RPC_ERROR_CODES) {
    if (msg.includes(rpcCode)) {
      const status = RPC_STATUS_MAP[rpcCode] ?? 400;
      const apiCode = RPC_API_CODE_MAP[rpcCode] ?? 'BAD_REQUEST';
      return fail(c, status, apiCode, RPC_ERROR_MESSAGES[rpcCode], { rpc_code: rpcCode });
    }
  }

  if (err.code === '23505') {
    return fail(c, 409, 'CONFLICT', 'Data sudah ada (duplikat)', { detail: err.details ?? msg });
  }
  if (err.code === '23503') {
    return fail(c, 409, 'CONFLICT', 'Data sedang digunakan atau referensi tidak ditemukan', {
      detail: err.details ?? msg,
    });
  }
  if (err.code === '23514' || err.code === '22P02' || err.code === '23502') {
    return fail(c, 400, 'VALIDATION_ERROR', 'Data tidak memenuhi aturan validasi database', {
      detail: err.details ?? msg,
    });
  }
  if (err.code === 'PGRST116') {
    return fail(c, 404, 'NOT_FOUND', 'Data tidak ditemukan');
  }

  return fail(c, 400, 'BAD_REQUEST', msg || fallbackMessage);
}

/** Escape commas/dots/parentheses for PostgREST `.or()` filter strings. */
export function sanitizeSearchTerm(term: string): string {
  return term.replace(/[,()*%\\]/g, ' ').trim();
}

/** Compute inclusive start/end indices for Supabase `.range(from, to)`. */
export function paginateRange(page: number, pageSize: number): { from: number; to: number } {
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  return { from, to };
}
