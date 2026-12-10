import './test-shims';
import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiClientError,
  apiClient,
  configureApiClient,
  isLockActive,
  withInFlightLock,
} from '@/core/connection/apiClient';
import { getConnectionStatus, setConnectionStatus } from '@/core/connection/connectionState';
import { resetTestShims } from './test-shims';

describe('Frontend Connection Handler & Resilient apiClient', () => {
  beforeEach(() => {
    resetTestShims();
    setConnectionStatus('online');
    configureApiClient({
      getAccessToken: () => 'test-jwt-token',
      getTimezone: () => 'Asia/Makassar',
      onUnauthorized: undefined,
    });
  });

  it('injects Authorization Bearer, X-Request-Locale, X-Request-Timezone, and unwraps ApiSuccess', async () => {
    let seenHeaders: Headers | null = null;
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      seenHeaders = new Headers(init?.headers);
      return new Response(JSON.stringify({ success: true, data: { ok: true } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const data = await apiClient.get<{ ok: boolean }>('/regions');
    assert.deepEqual(data, { ok: true });
    assert.equal(seenHeaders?.get('Authorization'), 'Bearer test-jwt-token');
    assert.equal(seenHeaders?.get('X-Request-Locale'), 'id-ID');
    assert.equal(seenHeaders?.get('X-Request-Timezone'), 'Asia/Makassar');
  });

  it('retries GET requests up to 2 times on network errors and does NOT retry POST mutations', async () => {
    let getCalls = 0;
    globalThis.fetch = (async () => {
      getCalls += 1;
      if (getCalls < 3) {
        throw new TypeError('Network failure');
      }
      return new Response(JSON.stringify({ success: true, data: ['ok'] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const res = await apiClient.get<string[]>('/regions');
    assert.deepEqual(res, ['ok']);
    assert.equal(getCalls, 3);

    let postCalls = 0;
    globalThis.fetch = (async () => {
      postCalls += 1;
      throw new TypeError('Network failure');
    }) as typeof fetch;

    await assert.rejects(
      () => apiClient.post('/ess', { reason: 'test' }),
      (err: unknown) => err instanceof ApiClientError && err.code === 'NETWORK_ERROR',
    );
    assert.equal(postCalls, 1);
  });

  it('blocks clock_in / clock_out mutations when offline with clear Indonesian error message', async () => {
    Object.defineProperty(globalThis.navigator, 'onLine', { value: false, configurable: true });
    setConnectionStatus('offline');
    assert.equal(getConnectionStatus(), 'offline');

    let fetchCalled = false;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    await assert.rejects(
      () =>
        apiClient.post(
          '/attendances/clock-in',
          { lat: -6.2, lng: 106.8, accuracy_m: 10, photo_path: 'u/in.webp' },
          { criticalOperation: 'clock_in' },
        ),
      (err: unknown) =>
        err instanceof ApiClientError &&
        err.code === 'OFFLINE_BLOCKED' &&
        /offline/i.test(err.message),
    );
    assert.equal(fetchCalled, false);
  });

  it('prevents double submit via withInFlightLock and refreshes token on 401', async () => {
    let executions = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const p1 = withInFlightLock('clock:in', async () => {
      executions += 1;
      await gate;
      return 'done';
    });
    assert.equal(isLockActive('clock:in'), true);
    const p2 = withInFlightLock('clock:in', async () => {
      executions += 1;
      return 'duplicate';
    });

    release();
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(executions, 1);
    assert.equal(r1, 'done');
    assert.equal(r2, 'done');
    assert.equal(isLockActive('clock:in'), false);

    // 401 refresh flow
    let callCount = 0;
    let activeToken = 'expired-token';
    configureApiClient({
      getAccessToken: () => activeToken,
      onUnauthorized: async () => {
        activeToken = 'fresh-token';
        return activeToken;
      },
    });
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      callCount += 1;
      const authHeader = new Headers(init?.headers).get('Authorization');
      if (authHeader === 'Bearer expired-token') {
        return new Response(
          JSON.stringify({ success: false, error: { code: 'UNAUTHORIZED', message: 'Expired' } }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ success: true, data: { refreshed: true } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const refreshedRes = await apiClient.get<{ refreshed: boolean }>('/auth/me');
    assert.deepEqual(refreshedRes, { refreshed: true });
    assert.equal(callCount, 2);
  });
});
