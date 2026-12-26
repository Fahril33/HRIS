import { NextRequest, NextResponse } from 'next/server';
import { ACCESS_COOKIE } from '@/server/apiProxy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const NO_STORE = { 'Cache-Control': 'no-store, private', Pragma: 'no-cache' };
const ALLOWED_RASTER_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

interface DailyReportDetailEnvelope {
  data?: {
    items?: Array<{
      id?: string;
      photo_url?: string | null;
    }>;
  };
}

function jsonError(status: number, message: string) {
  return NextResponse.json({ success: false, message }, { status, headers: NO_STORE });
}

function isBlockedPrivateHost(hostname: string, allowLocalDev: boolean): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  // Always block cloud metadata endpoints
  if (
    h === '169.254.169.254' ||
    h === '169.254.170.2' ||
    h === 'metadata.google.internal' ||
    h === 'metadata.goog' ||
    h === 'fd00:ec2::254' ||
    h.startsWith('169.254.') ||
    h.startsWith('fe80:')
  ) {
    return true;
  }
  if (allowLocalDev && (h === 'localhost' || h === '127.0.0.1' || h === '::1')) {
    return false;
  }
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '::' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.startsWith('127.') ||
    h.startsWith('10.') ||
    h.startsWith('192.168.') ||
    h.startsWith('fc') ||
    h.startsWith('fd')
  ) {
    return true;
  }
  const m172 = /^172\.(\d+)\./.exec(h);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function isRasterImageSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return true;
  }
  // GIF: GIF87a / GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return true;
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return true;
  }
  // AVIF / ISO BMFF: ....ftyp
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    return true;
  }
  return false;
}

async function readBoundedBytes(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  const declaredLength = Number(response.headers.get('content-length') ?? '0');
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return null;
  }
  if (!response.body) {
    const ab = await response.arrayBuffer();
    if (ab.byteLength === 0 || ab.byteLength > maxBytes) return null;
    return new Uint8Array(ab);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) return null;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

/**
 * Same-origin authenticated photo fetcher for client-side Daily Report PDF rendering.
 * Never accepts a client-supplied URL (zero SSRF): it resolves the authoritative
 * presigned `photo_url` from the backend using the caller's HttpOnly access cookie,
 * validates raster-only MIME + magic bytes, enforces a streaming 5 MB limit, and
 * serves with strict sandbox CSP + no-store headers so mobile/desktop browsers never
 * hit storage CORS errors or same-origin SVG XSS.
 */
export async function GET(request: NextRequest) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return jsonError(403, 'Asal permintaan tidak diizinkan.');
  }

  const reportId = request.nextUrl.searchParams.get('reportId')?.trim() ?? '';
  const itemId = request.nextUrl.searchParams.get('itemId')?.trim() ?? '';
  if (!UUID_RE.test(reportId) || !UUID_RE.test(itemId)) {
    return jsonError(400, 'Parameter reportId atau itemId tidak valid.');
  }

  const accessToken = request.cookies.get(ACCESS_COOKIE)?.value;
  if (!accessToken) {
    return jsonError(401, 'Silakan masuk kembali.');
  }

  try {
    const upstreamOrigin = new URL((process.env.API_ORIGIN ?? 'http://localhost:8080').trim());
    if (
      !['http:', 'https:'].includes(upstreamOrigin.protocol) ||
      upstreamOrigin.username ||
      upstreamOrigin.password
    ) {
      return jsonError(502, 'Konfigurasi layanan API tidak valid.');
    }
    const basePath = upstreamOrigin.pathname.replace(/\/+$/, '').replace(/\/api\/v1$/, '');
    const detailUrl = new URL(`${upstreamOrigin.origin}${basePath}/api/v1/daily-reports/${reportId}`);

    const detailRes = await fetch(detailUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });

    if (!detailRes.ok) {
      return jsonError(detailRes.status, 'Gagal memuat rincian laporan harian.');
    }

    const payload = (await detailRes.json()) as DailyReportDetailEnvelope;
    const item = payload.data?.items?.find((entry) => entry.id === itemId);
    const rawPhotoUrl = item?.photo_url?.trim();
    if (!rawPhotoUrl) {
      return jsonError(404, 'Foto lampiran tidak ditemukan.');
    }

    const photoUrl = new URL(rawPhotoUrl);
    const allowLocalDev = process.env.NODE_ENV !== 'production';
    if (
      !['http:', 'https:'].includes(photoUrl.protocol) ||
      photoUrl.username ||
      photoUrl.password ||
      isBlockedPrivateHost(photoUrl.hostname, allowLocalDev)
    ) {
      return jsonError(502, 'Tautan foto tidak valid.');
    }

    const imgRes = await fetch(photoUrl, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });

    if (!imgRes.ok) {
      return jsonError(502, 'Gagal mengambil foto lampiran dari penyimpanan.');
    }

    const contentType = (imgRes.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    if (!ALLOWED_RASTER_MIME.has(contentType)) {
      return jsonError(415, 'Format berkas lampiran tidak didukung (hanya gambar raster).');
    }

    const bytes = await readBoundedBytes(imgRes, MAX_PHOTO_BYTES);
    if (!bytes) {
      return jsonError(413, 'Ukuran foto lampiran tidak valid.');
    }
    if (!isRasterImageSignature(bytes)) {
      return jsonError(415, 'Isi berkas lampiran bukan gambar raster yang valid.');
    }

    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        'Content-Type': contentType === 'image/jpg' ? 'image/jpeg' : contentType,
        'Cache-Control': 'no-store, private',
        Pragma: 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  } catch {
    return jsonError(502, 'Gagal memuat foto lampiran.');
  }
}
