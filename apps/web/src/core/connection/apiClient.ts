import {
  APP_CONSTANTS,
  DEFAULT_TIMEZONE,
  RPC_ERROR_MESSAGES,
  isApiError,
  type ApiSuccess,
  type PaginationMeta,
  type RpcErrorCode,
} from '@hris/shared';
import { env } from '@/env';
import { sanitizeDownloadFilename } from '@/lib/safeUrl';
import { getConnectionStatus } from './connectionState';

export type CriticalOperation = 'clock_in' | 'clock_out' | 'mutation';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(
    message: string,
    options: { status?: number; code?: string; details?: unknown } = {},
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = options.status ?? 0;
    this.code = options.code ?? 'INTERNAL_ERROR';
    this.details = options.details;
  }
}

interface ApiClientConfig {
  getAccessToken: () => string | null;
  getTimezone: () => string;
  onUnauthorized?: () => Promise<boolean | string | null> | void;
}

let clientConfig: ApiClientConfig = {
  getAccessToken: () => null,
  getTimezone: () => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TIMEZONE;
    } catch {
      return DEFAULT_TIMEZONE;
    }
  },
};

export function configureApiClient(next: Partial<ApiClientConfig>): void {
  clientConfig = { ...clientConfig, ...next };
}

/**
 * Triggers the configured single-flight unauthorized refresh handler (used by
 * non-JSON callers like PDF photo loaders so they never race raw `/auth/refresh`).
 */
export async function triggerUnauthorizedRefresh(): Promise<boolean> {
  if (!clientConfig.onUnauthorized) return false;
  return Boolean(await clientConfig.onUnauthorized());
}

const inFlightLocks = new Map<string, Promise<unknown>>();

/**
 * Prevents concurrent duplicate execution for the same operation key (e.g. double tap on clock_in).
 */
export function withInFlightLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
  const existing = inFlightLocks.get(lockKey);
  if (existing) {
    return existing as Promise<T>;
  }

  const promise = task().finally(() => {
    inFlightLocks.delete(lockKey);
  });

  inFlightLocks.set(lockKey, promise);
  return promise;
}

export function isLockActive(lockKey: string): boolean {
  return inFlightLocks.has(lockKey);
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  query?: Record<string, string | number | boolean | null | undefined>;
  timeoutMs?: number;
  /** Skip Authorization header (for public endpoints such as /api/recruitment/public/*). */
  skipAuth?: boolean;
  /** Skip automatic 401 refresh + retry (e.g. POST /auth/change-password when current password is wrong). */
  skipUnauthorizedRetry?: boolean;
  /** Optional in-flight lock key to deduplicate concurrent identical requests. Pass '' to opt out on non-GET. */
  lockKey?: string;
  /** Optional Idempotency-Key header for safe retries / duplicate click protection. */
  idempotencyKey?: string;
  /** Marks critical mutations (clock_in / clock_out / mutation) that must be blocked when offline. */
  criticalOperation?: CriticalOperation;
  /** Override offline blocking (default: blocks all non-GET mutations when offline). */
  allowOffline?: boolean;
  /** Override timezone header for this specific request. */
  timezone?: string;
}

function buildUrl(
  path: string,
  query?: Record<string, string | number | boolean | null | undefined>,
): string {
  const base = env.NEXT_PUBLIC_API_BASE_URL.replace(/\/+$/, '');
  if (base !== '/api/v1' || /[\\?#]/.test(path) || path.includes('..') || path.startsWith('//')) {
    throw new ApiClientError('Alamat API tidak diizinkan.', { code: 'UNSAFE_API_URL' });
  }
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const fullPath = cleanPath.startsWith(base) ? cleanPath : `${base}${cleanPath}`;

  if (!query) return fullPath;

  const params = new URLSearchParams();
  for (const [key, val] of Object.entries(query)) {
    if (val !== undefined && val !== null && val !== '') {
      params.set(key, String(val));
    }
  }
  const qs = params.toString();
  return qs ? `${fullPath}?${qs}` : fullPath;
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function resolveOfflineMessage(op?: CriticalOperation): string {
  if (op === 'clock_in' || op === 'clock_out') {
    return 'Absensi tidak dapat dilakukan saat offline. Pastikan perangkat terhubung ke internet lalu coba lagi.';
  }
  return 'Koneksi internet terputus. Permintaan ini tidak dapat diproses saat offline.';
}

function resolveRpcOrApiMessage(code: string, fallback: string): string {
  if (code in RPC_ERROR_MESSAGES) {
    return RPC_ERROR_MESSAGES[code as RpcErrorCode];
  }
  return fallback;
}

function createTimedSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal | null,
): { signal: AbortSignal; cleanup: () => void } {
  const ctrl = new AbortController();
  const onExternalAbort = () => ctrl.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      ctrl.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  return {
    signal: ctrl.signal,
    cleanup: () => {
      window.clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

async function executeFetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const { signal, cleanup } = createTimedSignal(timeoutMs, init.signal);
  try {
    return await fetch(url, { ...init, signal });
  } finally {
    cleanup();
  }
}

async function performRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
  hasRetriedUnauthorized = false,
): Promise<ApiSuccess<T>> {
  const method = (options.method ?? 'GET').toUpperCase();
  const isGet = method === 'GET';
  const offline =
    (typeof navigator !== 'undefined' && !navigator.onLine) || getConnectionStatus() === 'offline';

  if (!options.allowOffline && offline) {
    throw new ApiClientError(resolveOfflineMessage(options.criticalOperation), {
      status: 0,
      code: isGet ? 'OFFLINE' : 'OFFLINE_BLOCKED',
    });
  }

  const url = buildUrl(path, options.query);
  const timeoutMs = options.timeoutMs ?? 15_000;

  const headers = new Headers(options.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  headers.set('X-Request-Locale', env.NEXT_PUBLIC_DEFAULT_LOCALE);
  headers.set('X-Request-Timezone', options.timezone ?? clientConfig.getTimezone());

  if (options.idempotencyKey) {
    headers.set('Idempotency-Key', options.idempotencyKey);
  }

  // Cookies are attached only to the same-origin BFF. Browser code never handles bearer tokens.
  headers.delete('Authorization');

  let requestBody: BodyInit | undefined;
  if (options.body !== undefined) {
    if (
      options.body instanceof FormData ||
      options.body instanceof Blob ||
      typeof options.body === 'string'
    ) {
      requestBody = options.body;
    } else {
      if (!headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      requestBody = JSON.stringify(options.body);
    }
  }

  const fetchInit: RequestInit = {
    method,
    headers,
    body: requestBody,
    signal: options.signal,
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
  };

  const maxAttempts = isGet ? 1 + APP_CONSTANTS.API_GET_MAX_RETRIES : 1;
  let lastNetworkError: unknown = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const timed = createTimedSignal(timeoutMs, options.signal);
    try {
      const response = await fetch(url, { ...fetchInit, signal: timed.signal });

      if (
        response.status === 401 &&
        !options.skipAuth &&
        !options.skipUnauthorizedRetry &&
        !hasRetriedUnauthorized &&
        clientConfig.onUnauthorized
      ) {
        timed.cleanup();
        const refreshedToken = await clientConfig.onUnauthorized();
        if (refreshedToken) {
          return performRequest<T>(path, options, true);
        }
      }

      const contentType = response.headers.get('content-type') ?? '';
      const isJson = contentType.includes('application/json');
      const isNoContent =
        response.status === 204 ||
        response.status === 205 ||
        response.headers.get('content-length') === '0';

      let payload: unknown;
      if (isNoContent) {
        payload = null;
      } else if (response.ok) {
        // Never swallow truncated/corrupted JSON on 200 OK — let it throw so GET retries
        // and mutations fail honestly instead of returning `{ success: true, data: null }`.
        payload = isJson ? await response.json() : await response.text();
      } else {
        payload = isJson
          ? await response.json().catch(() => null)
          : await response.text().catch(() => '');
      }
      timed.cleanup();

      if (!response.ok) {
        if (
          typeof payload === 'object' &&
          payload !== null &&
          'success' in payload &&
          (payload as { success?: unknown }).success === false &&
          'error_code' in payload
        ) {
          const v2Err = payload as {
            error_code: string;
            message?: string;
            errors?: Record<string, string>;
          };
          throw new ApiClientError(
            resolveRpcOrApiMessage(v2Err.error_code, v2Err.message ?? 'Permintaan gagal'),
            {
              status: response.status,
              code: v2Err.error_code,
              details: v2Err.errors,
            },
          );
        }

        if (isApiError(payload) && payload.error && typeof payload.error.code === 'string') {
          throw new ApiClientError(
            resolveRpcOrApiMessage(payload.error.code, payload.error.message),
            {
              status: response.status,
              code: payload.error.code,
              details: payload.error.details,
            },
          );
        }

        const fallbackMsg =
          typeof payload === 'object' && payload !== null && 'message' in payload
            ? String((payload as { message: unknown }).message)
            : `Permintaan gagal (HTTP ${response.status})`;

        throw new ApiClientError(fallbackMsg, {
          status: response.status,
          code: response.status === 401 ? 'UNAUTHORIZED' : 'HTTP_ERROR',
          details: payload,
        });
      }

      if (typeof payload === 'object' && payload !== null && 'success' in payload) {
        const typed = payload as ApiSuccess<T>;
        return typed;
      }

      return { success: true, data: payload as T };
    } catch (err) {
      timed.cleanup();
      if (err instanceof ApiClientError) {
        const isTransientGateway =
          isGet && (err.status === 502 || err.status === 503 || err.status === 504);
        const stillOffline = typeof navigator !== 'undefined' && !navigator.onLine;
        if (isTransientGateway && !stillOffline && attempt < maxAttempts - 1) {
          const backoffMs = 400 * Math.pow(2, attempt);
          await sleep(backoffMs, options.signal);
          if (options.signal?.aborted) {
            throw new ApiClientError('Permintaan dibatalkan.', { status: 0, code: 'ABORTED' });
          }
          continue;
        }
        throw err;
      }

      if (options.signal?.aborted) {
        throw new ApiClientError('Permintaan dibatalkan.', { status: 0, code: 'ABORTED' });
      }

      lastNetworkError = err;
      const stillOffline = typeof navigator !== 'undefined' && !navigator.onLine;
      const canRetry = isGet && !stillOffline && attempt < maxAttempts - 1;
      if (canRetry) {
        const backoffMs = 400 * Math.pow(2, attempt);
        await sleep(backoffMs, options.signal);
        if (options.signal?.aborted) {
          throw new ApiClientError('Permintaan dibatalkan.', { status: 0, code: 'ABORTED' });
        }
        continue;
      }
    }
  }

  const isTimeout =
    lastNetworkError instanceof DOMException && lastNetworkError.name === 'AbortError';
  throw new ApiClientError(
    isTimeout
      ? 'Waktu tunggu koneksi ke server habis. Periksa koneksi internet Anda dan coba lagi.'
      : 'Gagal terhubung ke server. Periksa koneksi internet Anda dan coba lagi.',
    {
      status: 0,
      code: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      details: lastNetworkError,
    },
  );
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const exec = async () => {
    const res = await performRequest<T>(path, options);
    return res.data;
  };

  const method = (options.method ?? 'GET').toUpperCase();
  // Automatically guard every non-GET mutation against concurrent duplicate triggers
  // unless caller explicitly opts out via `lockKey: ''`.
  const resolvedLockKey =
    options.lockKey !== undefined
      ? options.lockKey
      : method !== 'GET'
        ? `${method}:${path}`
        : '';

  if (resolvedLockKey) {
    return withInFlightLock(resolvedLockKey, exec);
  }
  return exec();
}

export async function apiRequestWithMeta<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<{ data: T; meta?: PaginationMeta }> {
  const exec = async () => {
    const res = await performRequest<T>(path, options);
    const rawMeta = res.meta as (PaginationMeta & { limit?: number }) | undefined;
    const meta: PaginationMeta | undefined = rawMeta
      ? (() => {
          const pageSize = Math.max(1, rawMeta.page_size || rawMeta.limit || 20);
          const total = rawMeta.total ?? 0;
          return {
            page: rawMeta.page || 1,
            page_size: pageSize,
            total,
            total_pages: rawMeta.total_pages ?? Math.max(1, Math.ceil(total / pageSize)),
          };
        })()
      : undefined;
    return { data: res.data, meta };
  };

  if (options.lockKey) {
    return withInFlightLock(options.lockKey, exec);
  }
  return exec();
}

export async function downloadApiBlob(
  path: string,
  options: Omit<ApiRequestOptions, 'method' | 'body'> = {},
  hasRetriedUnauthorized = false,
): Promise<{ blob: Blob; filename: string | null }> {
  const offline =
    (typeof navigator !== 'undefined' && !navigator.onLine) || getConnectionStatus() === 'offline';
  if (!options.allowOffline && offline) {
    throw new ApiClientError('Koneksi internet terputus. Berkas tidak dapat diunduh saat offline.', {
      status: 0,
      code: 'OFFLINE',
    });
  }

  const url = buildUrl(path, options.query);
  const timeoutMs = options.timeoutMs ?? 25_000;
  const headers = new Headers(options.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/pdf, application/octet-stream, application/json');
  }
  headers.set('X-Request-Locale', env.NEXT_PUBLIC_DEFAULT_LOCALE);
  headers.set('X-Request-Timezone', options.timezone ?? clientConfig.getTimezone());
  headers.delete('Authorization');

  let response: Response;
  try {
    response = await executeFetchWithTimeout(
      url,
      {
        method: 'GET',
        headers,
        signal: options.signal,
        cache: 'no-store',
        credentials: 'same-origin',
        redirect: 'error',
      },
      timeoutMs,
    );
  } catch (err) {
    if (options.signal?.aborted) {
      throw new ApiClientError('Unduhan dibatalkan.', { status: 0, code: 'ABORTED' });
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiClientError('Unduhan terlalu lama. Periksa koneksi lalu ulangi.', {
        status: 0,
        code: 'TIMEOUT',
      });
    }
    throw new ApiClientError('Gagal menghubungi server untuk mengunduh berkas.', {
      status: 0,
      code: 'NETWORK_ERROR',
    });
  }

  if (
    response.status === 401 &&
    !options.skipAuth &&
    !hasRetriedUnauthorized &&
    clientConfig.onUnauthorized
  ) {
    const refreshed = await clientConfig.onUnauthorized();
    if (refreshed) {
      return downloadApiBlob(path, options, true);
    }
  }

  if (!response.ok) {
    const contentType = response.headers.get('content-type') ?? '';
    const payload: unknown = contentType.includes('application/json')
      ? await response.json().catch(() => null)
      : await response.text().catch(() => '');

    if (
      typeof payload === 'object' &&
      payload !== null &&
      'error_code' in payload &&
      'message' in payload
    ) {
      const errObj = payload as { error_code: string; message?: string; errors?: unknown };
      throw new ApiClientError(
        resolveRpcOrApiMessage(errObj.error_code, errObj.message ?? 'Gagal mengunduh berkas'),
        { status: response.status, code: errObj.error_code, details: errObj.errors },
      );
    }

    throw new ApiClientError(`Gagal mengunduh berkas (HTTP ${response.status})`, {
      status: response.status,
      code: response.status === 401 ? 'UNAUTHORIZED' : 'HTTP_ERROR',
    });
  }

  const disposition = response.headers.get('content-disposition') ?? '';
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  const plainMatch = /filename="?([^";]+)"?/i.exec(disposition);
  const rawName = utf8Match?.[1] ?? plainMatch?.[1] ?? null;
  let filename = rawName?.trim() ?? null;
  if (utf8Match && filename) {
    try { filename = decodeURIComponent(filename); } catch { /* Preserve a malformed encoded filename. */ }
  }
  filename = filename ? sanitizeDownloadFilename(filename) : null;

  const reader = response.body?.getReader();
  if (!reader) throw new ApiClientError('Berkas kosong.', { code: 'INVALID_DOCUMENT' });
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let downloadTimer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const onAbortStream = () => {
    void reader.cancel();
  };
  if (options.signal) {
    if (options.signal.aborted) {
      void reader.cancel();
      reader.releaseLock();
      throw new ApiClientError('Unduhan dibatalkan.', { status: 0, code: 'ABORTED' });
    }
    options.signal.addEventListener('abort', onAbortStream, { once: true });
  }
  try {
    downloadTimer = setTimeout(() => { timedOut = true; void reader.cancel(); }, timeoutMs);
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(new Uint8Array(value));
    }
    if (options.signal?.aborted) {
      throw new ApiClientError('Unduhan dibatalkan.', { status: 0, code: 'ABORTED' });
    }
    if (timedOut) throw new ApiClientError('Unduhan terlalu lama. Silakan ulangi.', { code: 'TIMEOUT' });
  } catch (err) {
    if (err instanceof ApiClientError) throw err;
    if (options.signal?.aborted) {
      throw new ApiClientError('Unduhan dibatalkan.', { status: 0, code: 'ABORTED' });
    }
    throw new ApiClientError('Koneksi terputus saat mengunduh berkas. Silakan ulangi.', {
      status: 0,
      code: 'NETWORK_ERROR',
    });
  } finally {
    clearTimeout(downloadTimer);
    options.signal?.removeEventListener('abort', onAbortStream);
    reader.releaseLock();
  }
  const blob = new Blob(chunks, { type: response.headers.get('content-type') ?? '' });
  const prefix = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  const isPdf = /(?:\/pdf|letter\.pdf)$/.test(path);
  const isWorkbook = path === '/payslips/export' || path === '/attendances/export';
  const pdfHeader = String.fromCharCode(...prefix.slice(0, 5)) === '%PDF-';
  const zipHeader = prefix[0] === 0x50 && prefix[1] === 0x4b && prefix[2] === 3 && prefix[3] === 4;
  if (!blob.size || (isPdf && !pdfHeader) || (isWorkbook && !zipHeader)) {
    throw new ApiClientError('Berkas yang diterima tidak valid. Silakan ulangi unduhan.', { code: 'INVALID_DOCUMENT' });
  }

  return {
    blob,
    filename,
  };
}

export const apiClient = {
  get: <T>(path: string, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'GET' }),

  getPaginated: <T>(path: string, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
    apiRequestWithMeta<T>(path, { ...options, method: 'GET' }),

  getBlob: (path: string, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
    downloadApiBlob(path, options),

  post: <T>(path: string, body?: unknown, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'POST', body }),

  patch: <T>(path: string, body?: unknown, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'PATCH', body }),

  put: <T>(path: string, body?: unknown, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'PUT', body }),

  del: <T>(path: string, options?: Omit<ApiRequestOptions, 'method'>) =>
    apiRequest<T>(path, { ...options, method: 'DELETE' }),
};
