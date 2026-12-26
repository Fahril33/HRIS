import { DEFAULT_TIMEZONE, REGION_TIMEZONE_ABBR, type RegionTimezone } from '@hris/shared';
import { documentTable as autoTable } from '@/features/documents/table';
import { PDF_BRAND } from '@/features/documents/pdfLayout';
import { jsPDF } from 'jspdf';
import type { UserOptions } from 'jspdf-autotable';
import type { DailyReportDTO } from '@/features/daily-reports/types';
import { apiClient, triggerUnauthorizedRefresh } from '@/core/connection/apiClient';

function formatReportDate(isoDate: string, timeZone: string): string {
  const formatter = new Intl.DateTimeFormat('id-ID', { dateStyle: 'full', timeZone });
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? isoDate : formatter.format(parsed);
}

function formatReportTimestamp(value: Date | string, timeZone: string): string {
  const tzAbbr = REGION_TIMEZONE_ABBR[timeZone as RegionTimezone] ?? 'WITA';
  const formatter = new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone,
  });
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '-';
  return `${formatter.format(d)} ${tzAbbr}`;
}

class PrintDocument {
  readonly pdf: jsPDF;
  y = 18;

  constructor(title: string, compress = true) {
    this.pdf = new jsPDF({ format: 'a4', compress });
    this.pdf.setProperties({ title, creator: 'Yudha Nusantara HRIS' });
    const pageWidth = this.pdf.internal.pageSize.getWidth();
    this.pdf.setFillColor(...PDF_BRAND.cobalt);
    this.pdf.rect(0, 0, pageWidth, 2.5, 'F');
    this.table({ body: [[title]], styles: { fontSize: 15, halign: 'center', fontStyle: 'bold' } });
  }

  table(options: UserOptions) {
    autoTable(this.pdf, {
      theme: 'plain', margin: { top: 15, bottom: 18, left: 15, right: 15 },
      startY: this.y, rowPageBreak: 'avoid', ...options,
      styles: { fontSize: 10, cellPadding: 2, textColor: 25, overflow: 'linebreak', ...options.styles },
    });
    this.y = (this.pdf as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 3;
  }

  fields(rows: (string | number)[][]) {
    this.table({ theme: 'grid', body: rows, columnStyles: { 0: { cellWidth: 62, fontStyle: 'bold' } } });
  }

  finish() {
    const count = this.pdf.getNumberOfPages();
    for (let page = 1; page <= count; page++) {
      this.pdf.setPage(page);
      this.pdf.setFont('helvetica', 'normal').setFontSize(8).setTextColor(65);
      this.pdf.text(`Halaman ${page} / ${count}`, 105, 288, { align: 'center' });
    }
    return this.pdf.output('blob');
  }
}

function resolvePhotoFetchUrl(reportId: string, item: { id?: string; photo_url?: string | null }): string | null {
  const raw = item.photo_url?.trim();
  if (!raw) return null;
  // Local/relative or inline data URLs can be loaded directly same-origin.
  if (raw.startsWith('/') || raw.startsWith('data:image/')) return raw;
  // Route external presigned storage URLs through the authenticated same-origin BFF endpoint
  // to avoid browser CORS failures on any device (iOS Safari, Android WebView, Desktop).
  if (/^https?:\/\//i.test(raw) && item.id) {
    return `/api/documents/daily-report-photo?reportId=${encodeURIComponent(reportId)}&itemId=${encodeURIComponent(item.id)}`;
  }
  return raw;
}

async function decodeImageToThumbnail(blob: Blob): Promise<LoadedPdfPhoto> {
  const maxDimension = 720;
  const canvas = document.createElement('canvas');
  try {
    let sourceWidth = 0;
    let sourceHeight = 0;
    let drawSource: CanvasImageSource | null = null;
    let cleanup: () => void = () => {};

    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(blob);
        sourceWidth = bitmap.width;
        sourceHeight = bitmap.height;
        drawSource = bitmap;
        cleanup = () => bitmap.close();
      } catch {
        // Fallback to HTMLImageElement on Safari 15–16 / older Android WebView
        // where createImageBitmap may reject valid image blobs.
        drawSource = null;
      }
    }

    if (!drawSource) {
      const objectUrl = URL.createObjectURL(blob);
      const image = new Image();
      try {
        await new Promise<void>((resolve, reject) => {
          image.onload = () => resolve();
          image.onerror = () => reject(new Error('Foto gagal didekode.'));
          image.src = objectUrl;
        });
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        throw err;
      }
      sourceWidth = image.naturalWidth;
      sourceHeight = image.naturalHeight;
      drawSource = image;
      cleanup = () => URL.revokeObjectURL(objectUrl);
    }

    try {
      if (!sourceWidth || !sourceHeight) throw new Error('Ukuran foto tidak valid.');
      const scale = Math.min(1, maxDimension / Math.max(sourceWidth, sourceHeight));
      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(sourceHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Foto gagal diproses.');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(drawSource, 0, 0, canvas.width, canvas.height);
      const fit = Math.min(44 / canvas.width, 34 / canvas.height);
      return {
        src: canvas.toDataURL('image/jpeg', 0.8),
        width: canvas.width * fit,
        height: canvas.height * fit,
      };
    } finally {
      cleanup();
    }
  } finally {
    // Release canvas GPU/RAM buffer immediately after extracting JPEG data URI.
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function loadThumbnail(url: string, timeoutMs: number): Promise<LoadedPdfPhoto> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    let res = await fetch(url, {
      credentials: 'same-origin',
      signal: controller.signal,
    });
    // If access cookie expired mid-export, coordinate through AuthContext's single-flight refresh lock.
    if (res.status === 401) {
      const refreshed = await triggerUnauthorizedRefresh().catch(() => false);
      if (refreshed) {
        res = await fetch(url, {
          credentials: 'same-origin',
          signal: controller.signal,
        });
      }
    }
    if (!res.ok) throw new Error('Foto gagal dimuat.');
    const blob = await res.blob();
    return await decodeImageToThumbnail(blob);
  } finally {
    window.clearTimeout(timer);
  }
}

export type LoadedPdfPhoto = { src: string; width: number; height: number };

export interface RenderDailyReportOptions {
  compress?: boolean;
  timeZone?: string;
  photoLoader?: (url: string, timeoutMs: number) => Promise<LoadedPdfPhoto>;
}

export async function daily(id: string, options?: RenderDailyReportOptions) {
  const report = await apiClient.get<DailyReportDTO>(`/daily-reports/${id}`);
  return renderDailyReport(report, id, options);
}

export async function renderDailyReport(
  report: DailyReportDTO,
  id: string,
  options?: RenderDailyReportOptions,
) {
  const items = [...(report.items ?? [])].sort((a, b) => a.sort_order - b.sort_order);
  if (items.length !== report.item_count) throw new Error('Rincian kegiatan belum lengkap.');

  const loader = options?.photoLoader ?? loadThumbnail;
  const photos: (LoadedPdfPhoto | null)[] = [];
  const deadline = Date.now() + 30_000;
  // Process photos sequentially (1 decoded bitmap + 1 canvas at a time) to stay memory-safe on mobile devices.
  for (const item of items) {
    const fetchUrl = resolvePhotoFetchUrl(id, item);
    if (!fetchUrl) {
      photos.push(null);
      continue;
    }
    const remainingMs = Math.max(1, Math.min(12_000, deadline - Date.now()));
    try {
      photos.push(await loader(fetchUrl, remainingMs));
    } catch {
      // Degrade gracefully per cell instead of failing the entire document.
      photos.push(null);
    }
  }
  const tz = options?.timeZone ?? DEFAULT_TIMEZONE;
  const statusLabel =
    report.status === 'SUBMITTED'
      ? 'SUBMITTED (Terkirim)'
      : report.status === 'DRAFT'
        ? 'DRAFT (Belum Dikirim)'
        : report.status;

  const doc = new PrintDocument('LAPORAN HARIAN KEGIATAN', options?.compress ?? true);
  doc.fields([
    ['Nama', report.employee_name],
    ['NIP / Kode Karyawan', report.employee_code || '-'],
    ['Satker', report.satker_name || '-'],
    ['Tanggal Laporan', formatReportDate(report.report_date, tz)],
    ['Status', statusLabel],
    ['Waktu Kirim', report.submitted_at ? formatReportTimestamp(report.submitted_at, tz) : '-'],
  ]);
  doc.table({ theme: 'grid', head: [['RINGKASAN KEGIATAN']], body: [[report.summary || '-']] });
  doc.table({ body: [['LAMPIRAN DOKUMENTASI KEGIATAN']], styles: { fontStyle: 'bold' } });
  if (items.length) {
    doc.table({
      theme: 'grid', head: [['No.', 'Waktu', 'Uraian kegiatan', 'Dokumentasi']],
      columnStyles: { 0: { cellWidth: 12 }, 1: { cellWidth: 27 }, 3: { cellWidth: 50 } },
      body: items.map((item, i) => [
        i + 1,
        item.activity_time || '-',
        item.description,
        { content: photos[i] ? '' : 'Foto tidak tersedia', styles: { minCellHeight: photos[i] ? 40 : 10 } },
      ]),
      didDrawCell({ section, row, column, cell }) {
        const photo = photos[row.index];
        if (section === 'body' && column.index === 3 && photo) {
          doc.pdf.addImage(photo.src, 'JPEG', cell.x + (cell.width - photo.width) / 2,
            cell.y + (cell.height - photo.height) / 2, photo.width, photo.height);
        }
      },
    });
  } else doc.table({ body: [['Belum ada lampiran kegiatan.']] });
  doc.table({ body: [[`Dicetak pada ${formatReportTimestamp(new Date(), tz)}`]], styles: { halign: 'right', fontSize: 8 } });
  return { blob: doc.finish(), filename: `laporan-harian-${report.report_date}-${id.slice(0, 8)}.pdf` };
}

