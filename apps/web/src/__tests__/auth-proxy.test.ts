// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { ACCESS_COOKIE, REFRESH_COOKIE, proxyApi } from '@/server/apiProxy';

const origin = 'http://localhost:3000';
function request(path: string, method = 'POST', extra: Record<string, string> = {}, body?: string) {
  return new NextRequest(`${origin}/api/v1/${path}`, {
    method,
    headers: { origin, 'content-type': 'application/json', ...extra },
    ...(body ? { body } : {}),
  });
}
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ success: status < 400, data, message: 'API response' }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
const tokens = { access_token: 'access-secret', refresh_token: 'refresh-secret', expires_in: 900 };
const cookies = { cookie: `${ACCESS_COOKIE}=access-secret; ${REFRESH_COOKIE}=refresh-secret` };

describe('Same-origin credential boundary', () => {
  beforeEach(() => {
    vi.stubEnv('APP_ORIGIN', origin);
    vi.stubEnv('API_ORIGIN', 'http://localhost:8080');
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('keeps both login tokens out of JSON and sets HttpOnly cookies', async () => {
    vi.mocked(fetch).mockResolvedValue(json({ tokens, user: { id: 'user-1' } }));
    const response = await proxyApi(
      request('auth/login', 'POST', {}, '{"email":"a@b.test","password":"password"}'),
      ['auth', 'login'],
    );
    const payload = await response.text();
    expect(payload).not.toContain('access-secret');
    expect(payload).not.toContain('refresh-secret');
    expect(JSON.parse(payload).data.user.id).toBe('user-1');
    expect(response.cookies.get(ACCESS_COOKIE)?.value).toBe(tokens.access_token);
    expect(response.headers.get('set-cookie')).toContain('HttpOnly');
    expect(response.headers.get('set-cookie')).toContain('SameSite=strict');
    expect(response.headers.get('cache-control')).toContain('no-store');
  });

  it.each(['https://evil.test', 'null', ''])(
    'rejects unsafe origin %s before contacting API',
    async (badOrigin) => {
      const response = await proxyApi(request('auth/login', 'POST', { origin: badOrigin }), [
        'auth',
        'login',
      ]);
      expect(response.status).toBe(403);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it.each(['localhost:3000', '127.0.0.1:3000', '192.168.1.20:3000'])(
    'accepts development Host %s when Next binds to 0.0.0.0',
    async (host) => {
      vi.stubEnv('APP_ORIGIN', '');
      vi.mocked(fetch).mockResolvedValue(json(tokens));
      const req = new NextRequest('http://0.0.0.0:3000/api/v1/auth/refresh', {
        method: 'POST',
        headers: { host, origin: `http://${host}`, ...cookies },
      });
      expect((await proxyApi(req, ['auth', 'refresh'])).status).toBe(200);
    },
  );

  it.each(['https://evil.test', 'http://localhost:3001', 'null', ''])(
    'rejects mismatched development Origin %s even with spoofed forwarded host',
    async (origin) => {
      vi.stubEnv('APP_ORIGIN', '');
      const req = new NextRequest('http://0.0.0.0:3000/api/v1/auth/refresh', {
        method: 'POST',
        headers: { host: 'localhost:3000', origin, 'x-forwarded-host': 'evil.test', ...cookies },
      });
      expect((await proxyApi(req, ['auth', 'refresh'])).status).toBe(403);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('rejects cross-site fetch metadata and path traversal', async () => {
    expect(
      (
        await proxyApi(request('employees', 'GET', { 'sec-fetch-site': 'cross-site' }), [
          'employees',
        ])
      ).status,
    ).toBe(403);
    expect((await proxyApi(request('employees', 'GET'), ['employees', '..', 'auth'])).status).toBe(
      404,
    );
    expect(
      (await proxyApi(request('employees', 'GET'), ['employees', 'secret.json'])).status,
    ).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('forwards leave modules including official letter PDF download', async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response('pdf-bytes', {
        headers: {
          'content-type': 'application/pdf',
          'content-disposition': 'attachment; filename="surat-cuti-SC-2026-12-0001.pdf"',
        },
      }),
    );
    const response = await proxyApi(
      request('leave-requests/req-1/letter.pdf', 'GET', cookies),
      ['leave-requests', 'req-1', 'letter.pdf'],
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('pdf-bytes');
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(response.headers.get('content-disposition')).toContain('surat-cuti-SC-2026-12-0001.pdf');
  });

  it('forwards compensations and payslips modules cleanly', async () => {
    vi.mocked(fetch).mockResolvedValue(json({ published_count: 2 }));
    const res = await proxyApi(
      request('payslips/publish', 'POST', cookies, '{"period_year":2026,"period_month":12}'),
      ['payslips', 'publish'],
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data.published_count).toBe(2);

    vi.mocked(fetch).mockResolvedValue(json({ total_rows: 1, success_count: 1, failed_count: 0, errors: [] }));
    const imp = await proxyApi(
      request('compensations/import', 'POST', cookies),
      ['compensations', 'import'],
    );
    expect(imp.status).toBe(200);

    vi.mocked(fetch).mockResolvedValue(
      new Response('pdf-bytes', {
        status: 200,
        headers: {
          'content-type': 'application/pdf',
          'content-disposition': 'attachment; filename="slip-gaji-EMP-001-2027-01.pdf"',
        },
      }),
    );
    const pdfRes = await proxyApi(
      request('payslips/slip-1/pdf', 'GET', cookies),
      ['payslips', 'slip-1', 'pdf'],
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get('content-type')).toBe('application/pdf');
    expect(pdfRes.headers.get('content-disposition')).toContain('slip-gaji-EMP-001-2027-01.pdf');

    vi.mocked(fetch).mockResolvedValue(
      new Response('xlsx-bytes', {
        status: 200,
        headers: {
          'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'content-disposition': 'attachment; filename="rekap-gaji-2027-01.xlsx"',
        },
      }),
    );
    const exportRes = await proxyApi(
      request('payslips/export?period_year=2027&period_month=1', 'GET', cookies),
      ['payslips', 'export'],
    );
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get('content-disposition')).toContain('rekap-gaji-2027-01.xlsx');

    vi.mocked(fetch).mockResolvedValue(
      json({ total_rows: 2, success_count: 2, failed_count: 0, errors: [] }),
    );
    const empImp = await proxyApi(
      request('employees/import', 'POST', cookies),
      ['employees', 'import'],
    );
    expect(empImp.status).toBe(200);
    expect((await empImp.json()).data.success_count).toBe(2);
  });

  it('takes refresh token only from the HttpOnly cookie, rotates without exposing tokens', async () => {
    vi.mocked(fetch).mockResolvedValue(json({ ...tokens, refresh_token: 'rotated-secret' }));
    const response = await proxyApi(
      request('auth/refresh', 'POST', cookies, '{"refresh_token":"attacker-token"}'),
      ['auth', 'refresh'],
    );
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0]![1]!.body as string)).toEqual({
      refresh_token: 'refresh-secret',
    });
    expect(response.cookies.get(REFRESH_COOKIE)?.value).toBe('rotated-secret');
    expect(await response.text()).not.toContain('secret');
  });

  it('does not send browser-supplied Authorization, cookies, or forwarded IP to Go', async () => {
    vi.mocked(fetch).mockResolvedValue(json([]));
    const response = await proxyApi(
      request('employees', 'GET', {
        ...cookies,
        Authorization: 'Bearer attacker',
        'x-forwarded-for': '1.2.3.4',
      }),
      ['employees'],
    );
    expect(response.status).toBe(200);
    const headers = new Headers(vi.mocked(fetch).mock.calls[0]![1]!.headers);
    expect(headers.get('authorization')).toBe('Bearer access-secret');
    expect(headers.has('cookie')).toBe(false);
    expect(headers.has('x-forwarded-for')).toBe(false);
    expect(headers.has('x-real-ip')).toBe(false);
  });

  it('forwards client IP only through explicitly configured trusted ingress header', async () => {
    vi.stubEnv('TRUSTED_CLIENT_IP_HEADER', 'x-real-ip');
    vi.mocked(fetch).mockResolvedValue(json([]));
    await proxyApi(request('employees', 'GET', { ...cookies, 'x-real-ip': '192.0.2.1' }), [
      'employees',
    ]);
    const forwardedHeaders = new Headers(vi.mocked(fetch).mock.calls[0]![1]!.headers);
    expect(forwardedHeaders.get('x-real-ip')).toBe('192.0.2.1');
    expect(forwardedHeaders.get('x-forwarded-for')).toBe('192.0.2.1');
  });

  it('rejects refresh without cookie without contacting Go', async () => {
    const response = await proxyApi(request('auth/refresh'), ['auth', 'refresh']);
    expect(response.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('clears cookies after refresh revocation, but preserves them during upstream outage', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(json(null, 401))
      .mockRejectedValueOnce(new Error('private connection detail'));
    const revoked = await proxyApi(request('auth/refresh', 'POST', cookies), ['auth', 'refresh']);
    expect(revoked.status).toBe(401);
    expect(revoked.headers.get('set-cookie')).toContain('Max-Age=0');
    const unavailable = await proxyApi(request('auth/refresh', 'POST', cookies), [
      'auth',
      'refresh',
    ]);
    expect(unavailable.status).toBe(502);
    expect(unavailable.headers.has('set-cookie')).toBe(false);
    expect(await unavailable.text()).not.toContain('private connection detail');
  });

  it('revokes logout with a renewed token when the access token has expired', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(json(null, 401))
      .mockResolvedValueOnce(json({ ...tokens, refresh_token: 'rotated' }))
      .mockResolvedValueOnce(json(null));
    const response = await proxyApi(request('auth/logout', 'POST', cookies), ['auth', 'logout']);
    expect(response.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(JSON.parse(vi.mocked(fetch).mock.calls[2]![1]!.body as string)).toEqual({
      refresh_token: 'rotated',
    });
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('preserves binary exports and never forwards upstream cookies', async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response('excel-bytes', {
        headers: {
          'content-type': 'application/octet-stream',
          'content-disposition': 'attachment; filename="attendance.xlsx"',
          'set-cookie': 'unsafe=value',
        },
      }),
    );
    const response = await proxyApi(request('attendances/export', 'GET', cookies), [
      'attendances',
      'export',
    ]);
    expect(await response.text()).toBe('excel-bytes');
    expect(response.headers.get('content-disposition')).toContain('attendance.xlsx');
    expect(response.headers.has('set-cookie')).toBe(false);
  });

  it('fails closed in production without canonical HTTPS origin and uses Secure host cookies', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('APP_ORIGIN', '');
    vi.resetModules();
    const productionProxy = await import('@/server/apiProxy');
    expect((await productionProxy.proxyApi(request('auth/login'), ['auth', 'login'])).status).toBe(
      503,
    );
    vi.stubEnv('APP_ORIGIN', 'https://hris.example.test');
    vi.mocked(fetch).mockResolvedValue(json({ tokens, user: { id: 'user-1' } }));
    const response = await productionProxy.proxyApi(
      request('auth/login', 'POST', { origin: 'https://hris.example.test' }),
      ['auth', 'login'],
    );
    expect(response.headers.get('set-cookie')).toContain('__Host-hris-access=');
    expect(response.headers.get('set-cookie')).toContain('Secure');
  });

  it('normalizes API_ORIGIN with /api/v1/ suffix without duplicating /api/v1', async () => {
    vi.stubEnv('API_ORIGIN', 'https://api.yudhanusantara.com/api/v1/');
    vi.mocked(fetch).mockResolvedValue(json({ status: 'healthy' }));
    const response = await proxyApi(request('healthz', 'GET'), ['healthz']);
    expect(response.status).toBe(200);
    const calledTarget = vi.mocked(fetch).mock.calls[0]?.[0];
    expect(String(calledTarget)).toBe('https://api.yudhanusantara.com/api/v1/healthz');
  });
});
