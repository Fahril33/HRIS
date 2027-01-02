import { NextRequest, NextResponse } from 'next/server';
import { isIP } from 'node:net';

// Only this server module handles bearer credentials. Never import it into client code.
const production = process.env.NODE_ENV === 'production';
export const ACCESS_COOKIE = production ? '__Host-hris-access' : 'hris-access';
export const REFRESH_COOKIE = production ? '__Host-hris-refresh' : 'hris-refresh';
const cookieOptions = {
  httpOnly: true,
  secure: production,
  sameSite: 'strict' as const,
  path: '/',
};
const noStore = { 'Cache-Control': 'no-store, private', Pragma: 'no-cache' };
const allowedMethods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);

// Lightweight sliding-window BFF rate limiter for public auth endpoints.
// Complements backend rate limiting and blocks brute-force floods at the Next.js edge.
const AUTH_RATE_LIMITS: Record<string, { max: number; windowMs: number }> = {
  'auth/login': { max: 15, windowMs: 5 * 60 * 1000 },
  'auth/register': { max: 8, windowMs: 10 * 60 * 1000 },
};
const authRateBuckets = new Map<string, number[]>();

function checkBffAuthRateLimit(endpoint: string, clientKey: string): number {
  const rule = AUTH_RATE_LIMITS[endpoint];
  if (!rule) return 0;
  const now = Date.now();
  const bucketKey = `${endpoint}:${clientKey}`;
  const prev = authRateBuckets.get(bucketKey) ?? [];
  const active = prev.filter((ts) => now - ts < rule.windowMs);
  if (active.length >= rule.max) {
    authRateBuckets.set(bucketKey, active);
    const oldest = active[0] ?? now;
    return Math.max(1, Math.ceil((rule.windowMs - (now - oldest)) / 1000));
  }
  active.push(now);
  authRateBuckets.set(bucketKey, active);
  // Periodic pruning & hard cap to prevent unbounded memory growth
  if (authRateBuckets.size >= 2000) {
    for (const [k, stamps] of authRateBuckets) {
      if (stamps.every((ts) => now - ts >= 10 * 60 * 1000)) {
        authRateBuckets.delete(k);
      }
    }
    if (authRateBuckets.size >= 2000) {
      const oldestKey = authRateBuckets.keys().next().value;
      if (oldestKey) authRateBuckets.delete(oldestKey);
    }
  }
  return 0;
}

const modules = new Set([
  'admin',
  'auth',
  'settings',
  'satkers',
  'positions',
  'employees',
  'shifts',
  'holidays',
  'attendances',
  'leave-types',
  'leave-requests',
  'compensations',
  'payslips',
  'daily-reports',
  'audit-logs',
  'leaderboard',
  'dashboard',
  'sync',
  'healthz',
]);

function error(status: number, message: string, code: string) {
  return NextResponse.json(
    { success: false, message, error_code: code },
    { status, headers: noStore },
  );
}

function clearCookies(response: NextResponse) {
  response.cookies.set(ACCESS_COOKIE, '', { ...cookieOptions, maxAge: 0 });
  response.cookies.set(REFRESH_COOKIE, '', { ...cookieOptions, maxAge: 0 });
}

async function readBody(request: NextRequest): Promise<ArrayBuffer | undefined> {
  if (!request.body) return undefined;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 6 * 1024 * 1024) {
      await reader.cancel();
      throw new RangeError('Request too large');
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body.buffer;
}

export async function proxyApi(request: NextRequest, path: string[]) {
  const method = request.method.toUpperCase();
  if (!allowedMethods.has(method)) {
    return error(405, 'Metode HTTP tidak diizinkan.', 'METHOD_NOT_ALLOWED');
  }
  if (
    !path[0] ||
    !modules.has(path[0]) ||
    path.some(
      (part, idx) =>
        part === '.' ||
        part === '..' ||
        (!/^[a-zA-Z0-9_-]+$/.test(part) &&
          !(path[0] === 'leave-requests' && idx === 2 && part === 'letter.pdf')),
    )
  ) {
    return error(404, 'Endpoint tidak ditemukan.', 'NOT_FOUND');
  }
  // Next dev may use its bind address (0.0.0.0) in nextUrl instead of the
  // browser-facing host. Compare with Host in development, never with the
  // supplied Origin or X-Forwarded-Host. Production requires a canonical origin.
  const configuredOrigin = process.env.APP_ORIGIN?.trim();
  const devOrigin = !production
    ? `${request.nextUrl.protocol}//${request.headers.get('host') ?? request.nextUrl.host}`
    : '';
  const appOrigin = configuredOrigin || devOrigin;
  if (!appOrigin || (production && !appOrigin.startsWith('https://'))) {
    return error(503, 'Konfigurasi keamanan server belum lengkap.', 'SERVICE_UNAVAILABLE');
  }
  if (
    request.headers.get('sec-fetch-site') === 'cross-site' ||
    (!['GET', 'HEAD'].includes(method) && request.headers.get('origin') !== appOrigin)
  ) {
    return error(403, 'Asal permintaan tidak diizinkan.', 'FORBIDDEN');
  }

  const endpoint = path.join('/');
  const tokenEndpoint = ['auth/login', 'auth/refresh', 'auth/logout'].includes(endpoint);
  if (tokenEndpoint && method !== 'POST')
    return error(405, 'Metode tidak diizinkan.', 'METHOD_NOT_ALLOWED');
  if (method === 'POST' && endpoint in AUTH_RATE_LIMITS && process.env.NODE_ENV !== 'test') {
    const trustedHeader = process.env.TRUSTED_CLIENT_IP_HEADER;
    const candidateIp = trustedHeader ? request.headers.get(trustedHeader)?.trim() : null;
    const rawIp = candidateIp && isIP(candidateIp) ? candidateIp : 'local';
    const retryAfterSec = checkBffAuthRateLimit(endpoint, rawIp);
    if (retryAfterSec > 0) {
      return NextResponse.json(
        {
          success: false,
          message: `Terlalu banyak percobaan. Coba lagi dalam ${retryAfterSec} detik.`,
          error_code: 'TOO_MANY_REQUESTS',
        },
        {
          status: 429,
          headers: { ...noStore, 'Retry-After': String(retryAfterSec) },
        },
      );
    }
  }
  const isRefresh = endpoint === 'auth/refresh';
  const isLogout = endpoint === 'auth/logout';
  const publicEndpoint = [
    'auth/login',
    'auth/register',
    'auth/registration-options',
    'healthz',
    'livez',
  ].includes(endpoint);
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  if ((isRefresh || isLogout) && !refreshToken) {
    const response = isLogout
      ? NextResponse.json({ success: true, data: null }, { headers: noStore })
      : error(401, 'Silakan masuk kembali.', 'UNAUTHORIZED');
    clearCookies(response);
    return response;
  }

  try {
    const upstreamOrigin = new URL((process.env.API_ORIGIN ?? 'http://localhost:8080').trim());
    if (
      !['http:', 'https:'].includes(upstreamOrigin.protocol) ||
      upstreamOrigin.username ||
      upstreamOrigin.password
    ) {
      throw new Error('Invalid API origin');
    }
    const basePath = upstreamOrigin.pathname.replace(/\/+$/, '').replace(/\/api\/v1$/, '');
    const apiBase = `${upstreamOrigin.origin}${basePath}/api/v1`;
    const url = new URL(`${apiBase}/${endpoint}`);
    url.search = request.nextUrl.search;
    const headers = new Headers({ Accept: 'application/json' });
    // Configure only behind an ingress that overwrites this header and blocks direct access.
    const trustedIPHeader = process.env.TRUSTED_CLIENT_IP_HEADER;
    const trustedIP = trustedIPHeader ? request.headers.get(trustedIPHeader) : null;
    if (trustedIP && isIP(trustedIP)) {
      headers.set('X-Real-IP', trustedIP);
      headers.set('X-Forwarded-For', trustedIP);
    }
    for (const key of [
      'content-type',
      'x-request-locale',
      'x-request-timezone',
      'idempotency-key',
      'user-agent',
    ]) {
      const value = request.headers.get(key);
      if (value) headers.set(key, value);
    }
    // Client Authorization, Cookie, Host and forwarding headers are deliberately not passed on.
    const accessToken = request.cookies.get(ACCESS_COOKIE)?.value;
    if (!publicEndpoint && accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    let body: BodyInit | undefined;
    if (isRefresh || isLogout) {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify({ refresh_token: refreshToken });
    } else if (!['GET', 'HEAD'].includes(method)) {
      body = await readBody(request);
    }
    const call = (target: URL, init: RequestInit) => {
      const timeoutSignal = AbortSignal.timeout(35_000);
      const combinedSignal =
        typeof AbortSignal.any === 'function'
          ? AbortSignal.any([request.signal, timeoutSignal])
          : timeoutSignal;
      return fetch(target, {
        ...init,
        cache: 'no-store',
        redirect: 'error',
        signal: combinedSignal,
      });
    };
    const isSafeRead = method === 'GET' || method === 'HEAD';
    let upstream: Response;
    try {
      upstream = await call(url, { method, headers, body });
    } catch (firstErr) {
      const errCause =
        firstErr && typeof firstErr === 'object' && 'cause' in firstErr
          ? (firstErr as { cause?: { code?: string } }).cause
          : undefined;
      const errCode = errCause?.code ?? (firstErr as { code?: string } | undefined)?.code ?? '';
      const isTransientSocket =
        errCode === 'UND_ERR_CONNECT_TIMEOUT' ||
        errCode === 'UND_ERR_SOCKET' ||
        errCode === 'ECONNRESET' ||
        errCode === 'ETIMEDOUT' ||
        errCode === 'EPIPE';
      if (isSafeRead && isTransientSocket && !request.signal.aborted) {
        upstream = await call(url, { method, headers, body });
      } else {
        throw firstErr;
      }
    }
    // Logout must revoke even when the short-lived access cookie has expired.
    if (isLogout && upstream.status === 401) {
      const renewed = await call(new URL(`${apiBase}/auth/refresh`), {
        method: 'POST',
        headers: new Headers({
          ...Object.fromEntries(headers),
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (renewed.ok) {
        const payload = await renewed.json();
        headers.set('Authorization', `Bearer ${payload.data.access_token}`);
        upstream = await call(url, {
          method,
          headers,
          body: JSON.stringify({ refresh_token: payload.data.refresh_token }),
        });
      } else {
        upstream = renewed;
      }
    }

    if (tokenEndpoint) {
      const payload = await upstream.json();
      if (!upstream.ok) {
        if (isLogout && [401, 403].includes(upstream.status)) {
          const response = NextResponse.json({ success: true, data: null }, { headers: noStore });
          clearCookies(response);
          return response;
        }
        const response = error(
          upstream.status,
          upstream.status >= 500
            ? 'Layanan autentikasi tidak tersedia.'
            : (payload.message ?? 'Autentikasi gagal.'),
          payload.error_code ?? 'AUTH_ERROR',
        );
        if ((isRefresh || isLogout) && [400, 401, 403].includes(upstream.status))
          clearCookies(response);
        return response;
      }
      if (isLogout) {
        const response = NextResponse.json({ success: true, data: null }, { headers: noStore });
        clearCookies(response);
        return response;
      }
      const tokens = isRefresh ? payload.data : payload.data.tokens;
      if (
        typeof tokens?.access_token !== 'string' ||
        typeof tokens?.refresh_token !== 'string' ||
        !Number.isInteger(tokens?.expires_in) ||
        tokens.expires_in <= 0
      )
        throw new Error('Invalid auth response');
      const response = NextResponse.json(
        {
          success: true,
          data: {
            expires_at: Math.floor(Date.now() / 1000) + tokens.expires_in,
            ...(isRefresh ? {} : { user: payload.data.user }),
          },
        },
        { headers: noStore },
      );
      response.cookies.set(ACCESS_COOKIE, tokens.access_token, {
        ...cookieOptions,
        maxAge: tokens.expires_in,
      });
      // The backend remains authoritative about expiry and revocation.
      response.cookies.set(REFRESH_COOKIE, tokens.refresh_token, cookieOptions);
      return response;
    }

    const responseHeaders = new Headers(noStore);
    for (const key of ['content-type', 'content-disposition', 'retry-after', 'allow']) {
      const value = upstream.headers.get(key);
      if (value) responseHeaders.set(key, value);
    }
    return new NextResponse(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch (cause) {
    if (cause instanceof RangeError)
      return error(413, 'Ukuran permintaan terlalu besar.', 'FILE_TOO_LARGE');
    const nested =
      cause && typeof cause === 'object' && 'cause' in cause
        ? (cause as { cause?: { code?: string; message?: string } }).cause
        : undefined;
    console.warn(
      `[apiProxy] 502 ${method} /${endpoint}:`,
      nested?.code ?? (cause instanceof Error ? cause.name : 'UNKNOWN'),
      nested?.message ?? (cause instanceof Error ? cause.message : String(cause)),
    );
    return error(502, 'Gagal menghubungi layanan API.', 'UPSTREAM_UNAVAILABLE');
  }
}
