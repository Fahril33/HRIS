import type { jsPDF } from 'jspdf';
import { DEFAULT_TIMEZONE, REGION_TIMEZONE_ABBR, type RegionTimezone } from '@hris/shared';
import { downloadBlob } from '@/features/admin-ops/format';

export const PDF_BRAND = {
  navy: [15, 23, 42] as [number, number, number],
  cobalt: [0, 34, 184] as [number, number, number],
  emerald: [4, 120, 87] as [number, number, number],
  emeraldBg: [236, 253, 245] as [number, number, number],
  emeraldText: [6, 95, 70] as [number, number, number],
  rose: [190, 18, 60] as [number, number, number],
  roseBg: [255, 241, 242] as [number, number, number],
  roseText: [159, 18, 57] as [number, number, number],
  amber: [217, 119, 6] as [number, number, number],
  amberBg: [255, 251, 235] as [number, number, number],
  amberBorder: [253, 230, 138] as [number, number, number],
  amberText: [146, 64, 14] as [number, number, number],
  slate50: [248, 250, 252] as [number, number, number],
  slate200: [226, 232, 240] as [number, number, number],
  slate400: [148, 163, 184] as [number, number, number],
  slate500: [100, 116, 139] as [number, number, number],
  slate700: [51, 65, 85] as [number, number, number],
  blue300: [147, 197, 253] as [number, number, number],
  slate300: [203, 213, 225] as [number, number, number],
} as const;

/**
 * Normalizes typography characters outside standard ASCII/Latin-1 for raw
 * `doc.text()` calls using built-in Helvetica (prevents mojibake like `â€”`).
 */
export function safePdfText(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/\u2022/g, '|')
    .replace(/\u00B7/g, '|')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00A0/g, ' ');
}

export function formatPdfPrintedAt(timeZone: string = DEFAULT_TIMEZONE): string {
  const tzAbbr =
    REGION_TIMEZONE_ABBR[timeZone as RegionTimezone] ?? 'WITA';
  const formatted = new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone,
  }).format(new Date());
  return safePdfText(`${formatted} ${tzAbbr}`);
}

export interface LandscapeHeaderOptions {
  title: string;
  subtitle: string;
  rightMeta?: string;
}

/**
 * Draws a crisp Yudha Nusantara HRIS executive header banner on an A4-landscape
 * jsPDF document (unit: mm) and returns the recommended `startY` for the first table.
 */
export function drawLandscapeReportHeader(doc: jsPDF, opts: LandscapeHeaderOptions): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;

  // Compact navy header band + cobalt accent stripe
  doc.setFillColor(...PDF_BRAND.navy);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setFillColor(...PDF_BRAND.cobalt);
  doc.rect(0, 0, pageWidth, 1.4, 'F');
  doc.rect(0, 22.8, pageWidth, 1.2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(255, 255, 255);
  doc.text(safePdfText(opts.title), marginX, 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...PDF_BRAND.slate300);
  doc.text(safePdfText(opts.subtitle), marginX, 18.2);

  if (opts.rightMeta) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...PDF_BRAND.blue300);
    doc.text(safePdfText(opts.rightMeta), pageWidth - marginX, 11.5, { align: 'right' });
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...PDF_BRAND.slate300);
  doc.text('YUDHA NUSANTARA HRIS', pageWidth - marginX, 18.2, { align: 'right' });

  return 29;
}

/**
 * Stamps consistent footer divider, print timestamp, and "Halaman X / Y"
 * across every page of a jsPDF document (supports both mm and pt units).
 */
export function stampPdfFooters(
  doc: jsPDF,
  opts: {
    unit?: 'mm' | 'pt';
    leftText?: string;
    timeZone?: string;
  } = {},
): void {
  const unit = opts.unit ?? 'mm';
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = unit === 'pt' ? 40 : 14;
  const footerY = unit === 'pt' ? pageHeight - 28 : pageHeight - 8;
  const lineY = unit === 'pt' ? footerY - 12 : footerY - 4;
  const fontSize = unit === 'pt' ? 7.8 : 7.5;
  const printedLabel = `Dicetak pada ${formatPdfPrintedAt(opts.timeZone)}`;
  const leftLabel = opts.leftText ? safePdfText(opts.leftText) : printedLabel;

  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page++) {
    doc.setPage(page);
    doc.setDrawColor(...PDF_BRAND.slate200);
    doc.setLineWidth(unit === 'pt' ? 0.6 : 0.25);
    doc.line(marginX, lineY, pageWidth - marginX, lineY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(...PDF_BRAND.slate500);
    doc.text(leftLabel, marginX, footerY);
    doc.text(`Halaman ${page} / ${pageCount}`, pageWidth - marginX, footerY, { align: 'right' });
  }
}

/**
 * Outputs jsPDF as a Blob and dispatches it through `downloadBlob()` so every
 * browser (Desktop Chrome/Safari, iOS Safari, Android WebView, standalone PWA)
 * gets both automatic download AND the persistent `DownloadNotice` fallback.
 */
export function savePdfViaBlob(doc: jsPDF, fileName: string): Blob {
  const blob = doc.output('blob');
  downloadBlob(blob, fileName);
  return blob;
}
