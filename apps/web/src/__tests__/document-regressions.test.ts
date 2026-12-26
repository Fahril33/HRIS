import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient, downloadApiBlob } from '@/core/connection/apiClient';
import { fetchAllPages } from '@/features/admin-ops/pagination';
import { daily, renderDailyReport } from '@/features/documents/pdf';
import type { DailyReportDTO } from '@/features/daily-reports/types';

// Minimal valid 1x1 white JPEG & PNG data URIs for jsPDF addImage regression tests.
const SAMPLE_JPEG_DATA_URI =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';
const SAMPLE_PNG_DATA_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2f8AAAAASUVORK5CYII=';

const BASE_REPORT: DailyReportDTO = {
  id: '11111111-1111-4111-8111-111111111111',
  report_date: '2026-12-26',
  status: 'DRAFT',
  summary: 'Ringkasan — uji em dash – en dash “kutip” • selesai',
  submitted_at: null,
  created_at: '2026-12-26T01:00:00Z',
  updated_at: '2026-12-26T01:00:00Z',
  user_id: '22222222-2222-4222-8222-222222222222',
  employee_name: 'QA Employee — Uji',
  employee_code: 'QA-001',
  satker_id: '33333333-3333-4333-8333-333333333333',
  satker_name: 'Satker Uji – Palu',
  item_count: 0,
  items: [],
};

async function readPdfLatin1(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  return Buffer.from(buf).toString('latin1');
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe('Complete exports', () => {
  it('retrieves every page beyond the previous twenty-page cutoff', async () => {
    vi.spyOn(apiClient, 'getPaginated').mockImplementation(async (_path, options) => ({
      data: [{ id: String(options?.query?.page) }],
      meta: { page: Number(options?.query?.page), page_size: 1, total: 23, total_pages: 23 },
    }) as never);
    expect(await fetchAllPages('/attendances', {})).toHaveLength(23);
  });
  it('rejects partial and changing result sets', async () => {
    vi.spyOn(apiClient, 'getPaginated').mockResolvedValue({
      data: [{ id: 'one' }], meta: { page: 1, page_size: 200, total: 2, total_pages: 1 },
    } as never);
    await expect(fetchAllPages('/attendances', {})).rejects.toThrow('belum lengkap');
  });
});
describe('Downloaded files', () => {
  it('rejects a JSON response masquerading as a successful PDF download', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"success":false}')));
    await expect(downloadApiBlob('/payslips/id/pdf')).rejects.toThrow('tidak valid');
  });
  it('accepts a PDF with a malformed percent escape in its filename', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('%PDF-1.4 content', {
      headers: { 'content-disposition': "attachment; filename*=UTF-8''slip%ZZ.pdf" },
    })));
    expect((await downloadApiBlob('/payslips/id/pdf')).filename).toBe('slip%ZZ.pdf');
  });
});
describe('Daily report PDF Unicode regressions (DRAFT & SUBMITTED)', () => {
  it('encodes em dash and WinAnsi punctuation cleanly in DRAFT PDF without mojibake', async () => {
    const { blob, filename } = await renderDailyReport(BASE_REPORT, BASE_REPORT.id, { compress: false });
    expect(filename).toBe('laporan-harian-2026-12-26-11111111.pdf');
    const raw = await readPdfLatin1(blob);
    // WinAnsi 0x97 is em dash (—); raw UTF-8 E2 80 94 ("â€”") must never appear.
    expect(raw).toContain('Ringkasan \x97 uji em dash \x96 en dash');
    expect(raw).not.toContain('\xe2\x80\x94');
  });

  it('encodes em dash cleanly in SUBMITTED PDF with photo attachment', async () => {
    const submittedReport: DailyReportDTO = {
      ...BASE_REPORT,
      status: 'SUBMITTED',
      submitted_at: '2026-12-26T01:30:00Z',
      item_count: 1,
      items: [
        {
          id: '44444444-4444-4444-8444-444444444444',
          sort_order: 1,
          description: 'Dokumentasi — pos utara – “aman”',
          photo_key: 'daily-reports/2026/12/26/sample.jpg',
          photo_url: 'https://storage.example.test/sample.jpg',
          activity_time: '08:30',
          created_at: '2026-12-26T01:15:00Z',
        },
      ],
    };

    const { blob } = await renderDailyReport(submittedReport, submittedReport.id, {
      compress: false,
      photoLoader: async () => ({ src: SAMPLE_JPEG_DATA_URI, width: 30, height: 30 }),
    });
    const raw = await readPdfLatin1(blob);
    expect(raw).toContain('SUBMITTED');
    expect(raw).toContain('Ringkasan \x97 uji em dash \x96 en dash');
    expect(raw).toContain('Dokumentasi \x97 pos utara \x96');
    expect(raw).toContain('/Subtype /Image');
    expect(raw).not.toContain('\xe2\x80\x94');
  });

  it('renders non-WinAnsi Unicode symbols (≤, →) via canvas fallback on SUBMITTED reports', async () => {
    const drawnTexts: string[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      font: '',
      textBaseline: 'top',
      fillStyle: '#000',
      textAlign: 'left',
      fillText: (text: string) => drawnTexts.push(text),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(SAMPLE_PNG_DATA_URI);

    const unicodeReport: DailyReportDTO = {
      ...BASE_REPORT,
      status: 'SUBMITTED',
      summary: 'Target ≤ 30 menit → selesai',
      item_count: 1,
      items: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          sort_order: 1,
          description: 'Cek lapangan ✓',
          photo_key: 'daily-reports/2026/12/26/sample.jpg',
          photo_url: 'https://storage.example.test/sample.jpg',
          activity_time: '09:00',
          created_at: '2026-12-26T01:15:00Z',
        },
      ],
    };

    const { blob } = await renderDailyReport(unicodeReport, unicodeReport.id, {
      compress: false,
      photoLoader: async () => ({ src: SAMPLE_JPEG_DATA_URI, width: 30, height: 30 }),
    });
    expect(drawnTexts.some((t) => t.includes('Target ≤ 30 menit → selesai'))).toBe(true);
    expect(drawnTexts.some((t) => t.includes('Cek lapangan ✓'))).toBe(true);
    const raw = await readPdfLatin1(blob);
    expect(raw).toContain('/Subtype /Image');
  });

  it('routes external storage photo URLs through the same-origin BFF and degrades gracefully without backend PDF fallback', async () => {
    const submittedReport: DailyReportDTO = {
      ...BASE_REPORT,
      status: 'SUBMITTED',
      submitted_at: '2026-12-26T01:30:00Z',
      item_count: 1,
      items: [
        {
          id: '44444444-4444-4444-8444-444444444444',
          sort_order: 1,
          description: 'Lampiran — uji same-origin & fallback sel',
          photo_key: 'daily-reports/2026/12/26/sample.jpg',
          photo_url: 'https://storage.example.test/private-photo.jpg',
          activity_time: '08:30',
          created_at: '2026-12-26T01:15:00Z',
        },
      ],
    };
    vi.spyOn(apiClient, 'get').mockResolvedValue(submittedReport);
    const getBlobSpy = vi.spyOn(apiClient, 'getBlob');

    const requestedUrls: string[] = [];
    const result = await daily(submittedReport.id, {
      compress: false,
      photoLoader: async (url) => {
        requestedUrls.push(url);
        throw new Error('Foto gagal dimuat.');
      },
    });
    expect(requestedUrls).toEqual([
      `/api/documents/daily-report-photo?reportId=${submittedReport.id}&itemId=44444444-4444-4444-8444-444444444444`,
    ]);
    expect(getBlobSpy).not.toHaveBeenCalled();
    expect(result.filename).toBe('laporan-harian-2026-12-26-11111111.pdf');
    const raw = await readPdfLatin1(result.blob);
    expect(raw).toContain('Foto tidak tersedia');
    expect(raw).toContain('Lampiran \x97 uji same-origin');
    expect(raw).not.toContain('\xe2\x80\x94');
  });
});
