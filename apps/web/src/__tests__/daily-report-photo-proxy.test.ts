// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as getDailyReportPhoto } from '../../app/api/documents/daily-report-photo/route';
import { ACCESS_COOKIE } from '@/server/apiProxy';

const REPORT_ID = '11111111-1111-4111-8111-111111111111';
const ITEM_ID = '22222222-2222-4222-8222-222222222222';
const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

function makePhotoRequest() {
  return new NextRequest(
    `https://app.yudhanusantara.com/api/documents/daily-report-photo?reportId=${REPORT_ID}&itemId=${ITEM_ID}`,
    {
      headers: {
        cookie: `${ACCESS_COOKIE}=test-token`,
      },
    },
  );
}

describe('BFF Daily Report Photo Proxy hardening', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects image/svg+xml with 415 to prevent same-origin stored XSS', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: { items: [{ id: ITEM_ID, photo_url: 'https://cdn.example.com/evil.svg' }] },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', {
          status: 200,
          headers: { 'content-type': 'image/svg+xml' },
        }),
      );

    const res = await getDailyReportPhoto(makePhotoRequest());
    expect(res.status).toBe(415);
    expect(res.headers.get('cache-control')).toContain('no-store');
  });

  it('rejects spoofed image/png whose magic bytes are SVG/HTML', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: { items: [{ id: ITEM_ID, photo_url: 'https://cdn.example.com/spoof.png' }] },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response('<svg onload=alert(1)></svg>', {
          status: 200,
          headers: { 'content-type': 'image/png' },
        }),
      );

    const res = await getDailyReportPhoto(makePhotoRequest());
    expect(res.status).toBe(415);
  });

  it('blocks cloud metadata SSRF URLs returned by upstream', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            items: [{ id: ITEM_ID, photo_url: 'http://169.254.169.254/latest/meta-data/' }],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const res = await getDailyReportPhoto(makePhotoRequest());
    expect(res.status).toBe(502);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects oversized upstream image (>5 MB) with 413 via bounded reader', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: { items: [{ id: ITEM_ID, photo_url: 'https://cdn.example.com/huge.png' }] },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(VALID_PNG_BYTES, {
          status: 200,
          headers: {
            'content-type': 'image/png',
            'content-length': String(6 * 1024 * 1024),
          },
        }),
      );

    const res = await getDailyReportPhoto(makePhotoRequest());
    expect(res.status).toBe(413);
  });

  it('serves valid raster PNG with strict sandbox CSP and no-store cache headers', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: { items: [{ id: ITEM_ID, photo_url: 'https://cdn.example.com/ok.png' }] },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(VALID_PNG_BYTES, {
          status: 200,
          headers: { 'content-type': 'image/png' },
        }),
      );

    const res = await getDailyReportPhoto(makePhotoRequest());
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toBe('no-store, private');
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });
});
