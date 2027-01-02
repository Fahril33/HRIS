import { jsPDF } from 'jspdf';
import type { Payslip } from '@hris/shared';
import { documentTable as autoTable } from '@/features/documents/table';
import {
  appendStyledSheet,
  createStyledWorkbook,
  downloadWorkbook,
  exportWorkbookToBlob,
} from '@/features/documents/excel';
import {
  PDF_BRAND,
  formatPdfPrintedAt,
  safePdfText,
  savePdfViaBlob,
} from '@/features/documents/pdfLayout';
import { formatPeriodLabel, formatRupiah } from '@/features/admin-hr/formatters';

export function extractManualNote(detail: Record<string, unknown> | undefined): string {
  if (!detail) return '';
  const raw = detail.manual_note ?? detail.note ?? detail.notes;
  return typeof raw === 'string' ? raw : '';
}

function readOptionalNumber(detail: Record<string, unknown> | undefined, keys: string[]): number | null {
  if (!detail) return null;
  for (const key of keys) {
    const val = detail[key];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
  }
  return null;
}

/**
 * Generates an Excel (.xlsx) template matching Wave 7A 8-column compensation import
 * (BPJS employee portions removed; server still accepts legacy 10-column files).
 * Sheet name MUST be `COMPENSATION`. NIK & Kode columns are explicitly typed as text (`@`).
 */
export async function downloadCompensationTemplateXlsx(): Promise<void> {
  const wb = createStyledWorkbook();
  appendStyledSheet(wb, {
    name: 'COMPENSATION',
    columns: [
      { header: 'NIK', width: 22, format: 'text' },
      { header: 'Kode Karyawan', width: 16, format: 'text' },
      { header: 'Email', width: 26, format: 'text' },
      { header: 'Gaji Pokok (IDR)', width: 20, format: 'integer' },
      { header: 'Tunjangan Tetap', width: 20, format: 'integer' },
      { header: 'BPJS Kes Perusahaan', width: 24, format: 'integer' },
      { header: 'BPJS TK Perusahaan', width: 24, format: 'integer' },
      { header: 'Berlaku Sejak (YYYY-MM-DD)', width: 26, format: 'text' },
    ],
    rows: [
      [
        '7271010101950001',
        'PLU-001',
        'contoh@company.test',
        3500000,
        500000,
        140000,
        150000,
        new Date().toISOString().slice(0, 10),
      ],
    ],
    autoFilter: false,
  });

  await downloadWorkbook(wb, 'template-import-kompensasi.xlsx');
}

/**
 * Generates an Excel (.xlsx) template for Employee Bulk Import.
 * Sheet name MUST be `EMPLOYEES` with NIK and Telepon formatted as text (`@`)
 * so Excel never strips leading zeros or converts 16-digit NIKs to scientific notation.
 */
export async function createEmployeeImportTemplateBlob(): Promise<Blob> {
  const wb = createStyledWorkbook();
  appendStyledSheet(wb, {
    name: 'EMPLOYEES',
    columns: [
      { header: 'NIK', width: 22, format: 'text' },
      { header: 'Kode Karyawan', width: 16, format: 'text' },
      { header: 'Nama Lengkap', width: 24, format: 'text' },
      { header: 'Email', width: 28, format: 'text' },
      { header: 'Telepon', width: 18, format: 'text' },
      { header: 'Role', width: 14, format: 'text' },
      { header: 'Satker', width: 18, format: 'text' },
      { header: 'Jabatan', width: 18, format: 'text' },
      { header: 'Shift', width: 16, format: 'text' },
      { header: 'Tanggal Masuk', width: 16, format: 'text' },
      { header: 'Nama Bank', width: 16, format: 'text' },
      { header: 'Nomor Rekening', width: 22, format: 'text' },
      { header: 'Nama Pemilik Rekening', width: 24, format: 'text' },
      { header: 'Password', width: 18, format: 'text' },
    ],
    rows: [
      [
        '7271010101950001',
        'PLU-001',
        'Contoh Karyawan',
        'contoh.karyawan@company.test',
        '081234567890',
        'EMPLOYEE',
        'PLU',
        'SEC',
        'PAGI',
        new Date().toISOString().slice(0, 10),
        'BRI',
        '123456789012',
        'Contoh Karyawan',
        '',
      ],
    ],
    autoFilter: false,
  });

  return exportWorkbookToBlob(wb);
}

export interface PayslipExcelMeta {
  periodMonth: number;
  periodYear: number;
  satkerLabel: string;
  statusLabel: string;
  searchQuery?: string;
}

/**
 * Exports all matching Payslips (Draft and/or Terbit according to active UI filters)
 * as a clean, finance-ready Excel (.xlsx) workbook with true numeric IDR columns and TOTAL row.
 */
export async function exportPayslipsToExcel(
  slips: Payslip[],
  meta: PayslipExcelMeta,
  fileName?: string,
): Promise<string> {
  const wb = createStyledWorkbook();
  const periodLabel = formatPeriodLabel(meta.periodMonth, meta.periodYear);
  const resolvedName =
    fileName ??
    `rekap-gaji-${meta.periodYear}-${String(meta.periodMonth).padStart(2, '0')}.xlsx`;

  const totals = {
    present: 0,
    late: 0,
    leave: 0,
    sick: 0,
    absent: 0,
    baseSalary: 0,
    allowance: 0,
    gross: 0,
    lateDed: 0,
    absentDed: 0,
    otherDed: 0,
    totalDed: 0,
    netSalary: 0,
  };

  const bodyRows = slips.map((s) => {
    const gross = s.base_salary_idr + s.allowance_idr;
    const totalDed =
      s.late_deduction_idr +
      s.absent_deduction_idr +
      s.bpjs_kesehatan_employee_idr +
      s.bpjs_tk_employee_idr +
      s.other_deductions_idr;

    totals.present += s.total_present_days;
    totals.late += s.total_late_count;
    totals.leave += s.total_leave_days;
    totals.sick += s.total_sick_days;
    totals.absent += s.total_absent_days;
    totals.baseSalary += s.base_salary_idr;
    totals.allowance += s.allowance_idr;
    totals.gross += gross;
    totals.lateDed += s.late_deduction_idr;
    totals.absentDed += s.absent_deduction_idr;
    totals.otherDed += s.other_deductions_idr;
    totals.totalDed += totalDed;
    totals.netSalary += s.net_salary_idr;

    return [
      s.employee_code || '-',
      s.employee_name,
      s.position_name || '-',
      s.satker_name || '-',
      s.bank_name || '-',
      s.bank_account_number || '-',
      s.bank_account_name || '-',
      s.total_present_days,
      s.total_late_count,
      s.total_leave_days,
      s.total_sick_days,
      s.total_absent_days,
      s.base_salary_idr,
      s.allowance_idr,
      gross,
      s.late_deduction_idr,
      s.absent_deduction_idr,
      s.other_deductions_idr,
      totalDed,
      s.net_salary_idr,
      s.is_published ? 'Terbit' : 'Draft',
      extractManualNote(s.breakdown_detail),
    ];
  });

  const filterSummaryParts = [
    `Satker: ${meta.satkerLabel}`,
    `Periode: ${periodLabel}`,
    `Status: ${meta.statusLabel}`,
    ...(meta.searchQuery ? [`Pencarian: "${meta.searchQuery}"`] : []),
    `Jumlah: ${slips.length} slip`,
    `Diekspor: ${formatPdfPrintedAt()}`,
  ];

  appendStyledSheet(wb, {
    name: 'REKAP GAJI',
    title: `Rekap Slip Gaji Karyawan - ${periodLabel}`,
    subtitle: filterSummaryParts.join('  |  '),
    columns: [
      { header: 'NIK / Kode', width: 20, format: 'text' },
      { header: 'Nama Karyawan', width: 26 },
      { header: 'Jabatan', width: 20 },
      { header: 'Satker', width: 22 },
      { header: 'Bank', width: 14, format: 'text' },
      { header: 'No. Rekening', width: 22, format: 'text' },
      { header: 'Nama Pemilik Rekening', width: 24, format: 'text' },
      { header: 'Hadir', width: 9, format: 'integer' },
      { header: 'Telat', width: 9, format: 'integer' },
      { header: 'Cuti', width: 9, format: 'integer' },
      { header: 'Sakit', width: 9, format: 'integer' },
      { header: 'Alpha', width: 9, format: 'integer' },
      { header: 'Gaji Pokok (IDR)', width: 19, format: 'currency' },
      { header: 'Tunjangan (IDR)', width: 19, format: 'currency' },
      { header: 'Total Pendapatan (IDR)', width: 21, format: 'currency' },
      { header: 'Denda Telat (IDR)', width: 18, format: 'currency' },
      { header: 'Potongan Alpha (IDR)', width: 20, format: 'currency' },
      { header: 'Potongan Lain (IDR)', width: 19, format: 'currency' },
      { header: 'Total Potongan (IDR)', width: 20, format: 'currency' },
      { header: 'Gaji Bersih (IDR)', width: 21, format: 'currency' },
      { header: 'Status', width: 11, align: 'center' },
      { header: 'Catatan Penyesuaian', width: 28, wrapText: true },
    ],
    rows: bodyRows,
    totalRow: [
      'TOTAL',
      `${slips.length} Karyawan`,
      '',
      '',
      '',
      '',
      '',
      totals.present,
      totals.late,
      totals.leave,
      totals.sick,
      totals.absent,
      totals.baseSalary,
      totals.allowance,
      totals.gross,
      totals.lateDed,
      totals.absentDed,
      totals.otherDed,
      totals.totalDed,
      totals.netSalary,
      '',
      '',
    ],
    emptyMessage: 'Tidak ada data slip gaji pada filter dan periode yang dipilih.',
  });

  await downloadWorkbook(wb, resolvedName);
  return resolvedName;
}

/**
 * Renders a symmetrical, executive-grade A4 Payslip PDF entirely client-side
 * using jsPDF + Unicode-safe `documentTable` + `savePdfViaBlob` (iOS/Android/Desktop safe).
 */
const SAFE_RASTER_DATA_URI_RE = /^data:image\/(png|jpeg|jpg|webp);base64,/i;
const SAFE_RASTER_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_SIGNATURE_FETCH_BYTES = 2 * 1024 * 1024;

/**
 * Resolves a payslip signature URL (raster data URI, relative BFF/API URL, or HTTPS URL)
 * into a `data:image/...` string safe for `jsPDF.addImage(...)`.
 * Rejects protocol-relative (`//`), SVG, oversized payloads, and times out after 8s.
 */
export async function resolvePayslipSignatureDataUrl(
  slip: Pick<Payslip, 'signature_url' | 'signer_signature_url'>,
): Promise<string | null> {
  const raw = slip.signature_url?.trim() || slip.signer_signature_url?.trim() || '';
  if (!raw) return null;
  if (SAFE_RASTER_DATA_URI_RE.test(raw)) return raw;
  if (raw.startsWith('//')) return null;

  const isRelativePath = raw.startsWith('/') && !raw.startsWith('//');
  const isHttpUrl = /^https?:\/\//i.test(raw);
  if (!isRelativePath && !isHttpUrl) return null;

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(raw, {
      credentials: isRelativePath ? 'include' : 'omit',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (
      blob.size === 0 ||
      blob.size > MAX_SIGNATURE_FETCH_BYTES ||
      !SAFE_RASTER_MIME_TYPES.has(blob.type.toLowerCase())
    ) {
      return null;
    }

    if (typeof FileReader !== 'undefined') {
      return await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    }
    const buf = Buffer.from(await blob.arrayBuffer());
    return `data:${blob.type};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

let cachedCompanyLogoDataUrl: string | null = null;

/**
 * Fetches and caches the full company logo PNG (`/assets/LOGO%20HRIS%20FULL.png`)
 * as a `data:image/...` string for crisp rendering inside `jsPDF` payslip headers.
 */
export async function resolveCompanyLogoDataUrl(): Promise<string | null> {
  if (cachedCompanyLogoDataUrl) return cachedCompanyLogoDataUrl;
  try {
    const res = await fetch('/assets/LOGO%20HRIS%20FULL.png', { cache: 'force-cache' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;

    let dataUrl: string | null = null;
    if (typeof FileReader !== 'undefined') {
      dataUrl = await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } else {
      const buf = Buffer.from(await blob.arrayBuffer());
      dataUrl = `data:${blob.type};base64,${buf.toString('base64')}`;
    }
    if (dataUrl) cachedCompanyLogoDataUrl = dataUrl;
    return dataUrl;
  } catch {
    return null;
  }
}

export interface PayslipPdfOptions {
  logoDataUrl?: string | null;
}

export function downloadPayslipPdfV2(slip: Payslip, options?: PayslipPdfOptions): string {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const pageWidth = doc.internal.pageSize.getWidth(); // 595.28 pt
  const pageHeight = doc.internal.pageSize.getHeight(); // 841.89 pt
  const marginX = 40;
  const contentWidth = pageWidth - marginX * 2; // 515.28 pt
  const periodLabel = safePdfText(formatPeriodLabel(slip.period_month, slip.period_year));
  const statusText = slip.is_published ? 'TERBIT' : 'DRAFT';

  doc.setProperties({
    title: safePdfText(`Slip Gaji - ${slip.employee_name} (${periodLabel})`),
    creator: 'Yudha Nusantara HRIS',
  });

  // 1. Top Official White Letterhead Banner (keeps full dark-blue/red YN logo crisp)
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageWidth, 94, 'F');
  doc.setFillColor(...PDF_BRAND.cobalt);
  doc.rect(0, 0, pageWidth, 5, 'F');
  doc.setFillColor(...PDF_BRAND.slate200);
  doc.rect(0, 93, pageWidth, 1.5, 'F');

  const logoUrl =
    options?.logoDataUrl && options.logoDataUrl.startsWith('data:image/')
      ? options.logoDataUrl
      : null;
  if (logoUrl) {
    try {
      // LOGO HRIS FULL.png is 600x200 (3:1 ratio)
      doc.addImage(logoUrl, 'PNG', marginX, 16, 150, 50, undefined, 'FAST');
    } catch {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.setTextColor(...PDF_BRAND.navy);
      doc.text('YUDHA NUSANTARA HRIS', marginX, 42);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...PDF_BRAND.cobalt);
    doc.text('SLIP GAJI KARYAWAN', marginX, 74);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...PDF_BRAND.slate500);
    doc.text('Dokumen Resmi Rincian Penghasilan & Potongan', marginX, 85);
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(...PDF_BRAND.navy);
    doc.text('YUDHA NUSANTARA HRIS', marginX, 38);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...PDF_BRAND.cobalt);
    doc.text('SLIP GAJI KARYAWAN', marginX, 56);

    doc.setFontSize(8.5);
    doc.setTextColor(...PDF_BRAND.slate500);
    doc.text('Dokumen Resmi Rincian Penghasilan & Potongan', marginX, 72);
  }

  // Right side: Status badge + Period info
  const badgeW = 68;
  const badgeH = 19;
  const badgeX = pageWidth - marginX - badgeW;
  const badgeY = 22;
  if (slip.is_published) {
    doc.setFillColor(16, 185, 129);
  } else {
    doc.setFillColor(...PDF_BRAND.amber);
  }
  doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 9.5, 9.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text(statusText, badgeX + badgeW / 2, badgeY + 12.5, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...PDF_BRAND.navy);
  doc.text(`Periode: ${periodLabel}`, pageWidth - marginX, 60, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...PDF_BRAND.slate500);
  doc.text(`${slip.period_start_date} s.d. ${slip.period_end_date}`, pageWidth - marginX, 74, {
    align: 'right',
  });

  // 2. Employee Identity Card (2-column symmetrical grid; expands cleanly when bank details exist)
  const infoY = 112;
  const hasBankInfo = Boolean(slip.bank_account_number || slip.bank_name || slip.bank_account_name);
  const infoH = hasBankInfo ? 114 : 82;
  const midX = marginX + contentWidth / 2;

  doc.setFillColor(...PDF_BRAND.slate50);
  doc.setDrawColor(...PDF_BRAND.slate200);
  doc.setLineWidth(0.8);
  doc.roundedRect(marginX, infoY, contentWidth, infoH, 6, 6, 'FD');
  doc.line(midX, infoY + 12, midX, infoY + infoH - 12);

  const drawInfoField = (x: number, y: number, label: string, value: string, maxW: number) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...PDF_BRAND.slate500);
    doc.text(label.toUpperCase(), x, y);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...PDF_BRAND.navy);
    const safeVal = safePdfText(value || '-');
    const clipped = doc.splitTextToSize(safeVal, maxW)[0] ?? safeVal;
    doc.text(clipped, x, y + 13);
  };

  const colMaxW = contentWidth / 2 - 28;
  drawInfoField(marginX + 14, infoY + 20, 'Nama Karyawan', slip.employee_name, colMaxW);
  drawInfoField(marginX + 14, infoY + 54, 'Kode / NIK', slip.employee_code ?? '-', colMaxW);
  drawInfoField(midX + 14, infoY + 20, 'Jabatan', slip.position_name ?? '-', colMaxW);
  drawInfoField(midX + 14, infoY + 54, 'Satker / Unit Kerja', slip.satker_name, colMaxW);
  if (hasBankInfo) {
    const rekeningDisplay = [slip.bank_account_number, slip.bank_name]
      .filter((v): v is string => Boolean(v && v.trim()))
      .join(' · ');
    drawInfoField(marginX + 14, infoY + 86, 'Rekening & Bank', rekeningDisplay || '-', colMaxW);
    if (slip.bank_account_name) {
      drawInfoField(midX + 14, infoY + 86, 'Atas Nama', slip.bank_account_name, colMaxW);
    }
  }

  // 3. Attendance KPI Strip (5 symmetrical equal-width cards)
  const kpiY = infoY + infoH + 16;
  const kpiGap = 8;
  const kpiCount = 5;
  const kpiW = (contentWidth - kpiGap * (kpiCount - 1)) / kpiCount;
  const kpiH = 48;

  const kpiItems: Array<{ label: string; value: string; accent: [number, number, number] }> = [
    { label: 'HADIR', value: `${slip.total_present_days} hr`, accent: PDF_BRAND.emerald },
    { label: 'TERLAMBAT', value: `${slip.total_late_count} kali`, accent: [180, 83, 9] },
    { label: 'CUTI', value: `${slip.total_leave_days} hr`, accent: PDF_BRAND.cobalt },
    { label: 'SAKIT', value: `${slip.total_sick_days} hr`, accent: PDF_BRAND.slate700 },
    { label: 'ALPHA', value: `${slip.total_absent_days} hr`, accent: PDF_BRAND.rose },
  ];

  kpiItems.forEach((kpi, idx) => {
    const x = marginX + idx * (kpiW + kpiGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...PDF_BRAND.slate200);
    doc.setLineWidth(0.75);
    doc.roundedRect(x, kpiY, kpiW, kpiH, 5, 5, 'FD');

    doc.setFillColor(...kpi.accent);
    doc.rect(x + 12, kpiY, kpiW - 24, 2.5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...PDF_BRAND.navy);
    doc.text(kpi.value, x + kpiW / 2, kpiY + 24, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...PDF_BRAND.slate500);
    doc.text(kpi.label, x + kpiW / 2, kpiY + 38, { align: 'center' });
  });

  const workingDays = readOptionalNumber(slip.breakdown_detail, ['working_days', 'total_working_days']);
  const dailyRate = readOptionalNumber(slip.breakdown_detail, ['daily_rate_idr', 'daily_rate']);
  let tablesStartY = kpiY + kpiH + 18;
  if (workingDays !== null || dailyRate !== null) {
    const metaParts: string[] = [];
    if (workingDays !== null) metaParts.push(`Hari Kerja Efektif: ${workingDays} hari`);
    if (dailyRate !== null) metaParts.push(`Tarif Harian: ${safePdfText(formatRupiah(dailyRate))}`);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(...PDF_BRAND.slate700);
    doc.text(metaParts.join('   |   '), pageWidth / 2, kpiY + kpiH + 14, { align: 'center' });
    tablesStartY = kpiY + kpiH + 26;
  }

  // 4. Side-by-Side Symmetrical Tables: PENDAPATAN & POTONGAN
  const colGap = 15.28;
  const halfWidth = (contentWidth - colGap) / 2;
  const rightTableX = marginX + halfWidth + colGap;

  const gross = slip.base_salary_idr + slip.allowance_idr;
  const totalDeduction =
    slip.late_deduction_idr +
    slip.absent_deduction_idr +
    slip.bpjs_kesehatan_employee_idr +
    slip.bpjs_tk_employee_idr +
    slip.other_deductions_idr;

  const deductionRows: string[][] = [
    ['Denda Terlambat', safePdfText(formatRupiah(slip.late_deduction_idr))],
    ['Potongan Alpha', safePdfText(formatRupiah(slip.absent_deduction_idr))],
    ...(slip.bpjs_kesehatan_employee_idr > 0
      ? [['BPJS Kesehatan', safePdfText(formatRupiah(slip.bpjs_kesehatan_employee_idr))]]
      : []),
    ...(slip.bpjs_tk_employee_idr > 0
      ? [['BPJS Ketenagakerjaan', safePdfText(formatRupiah(slip.bpjs_tk_employee_idr))]]
      : []),
    ['Potongan Lainnya', safePdfText(formatRupiah(slip.other_deductions_idr))],
    ['Total Potongan', safePdfText(formatRupiah(totalDeduction))],
  ];
  const deductionTotalRowIdx = deductionRows.length - 1;
  const incomeSpacerCount = Math.max(0, deductionRows.length - 3);
  const incomeRows: string[][] = [
    ['Gaji Pokok', safePdfText(formatRupiah(slip.base_salary_idr))],
    ['Tunjangan Tetap', safePdfText(formatRupiah(slip.allowance_idr))],
    ...Array.from({ length: incomeSpacerCount }, () => ['', '']),
    ['Total Pendapatan', safePdfText(formatRupiah(gross))],
  ];
  const incomeTotalRowIdx = incomeRows.length - 1;

  autoTable(doc, {
    startY: tablesStartY,
    margin: { left: marginX, right: pageWidth - (marginX + halfWidth) },
    tableWidth: halfWidth,
    head: [['PENDAPATAN', 'NOMINAL (IDR)']],
    body: incomeRows,
    theme: 'grid',
    headStyles: {
      fillColor: [...PDF_BRAND.emerald],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
      cellPadding: 7,
    },
    styles: {
      fontSize: 8.8,
      cellPadding: 6.5,
      textColor: [30, 41, 59],
      lineColor: [...PDF_BRAND.slate200],
      lineWidth: 0.5,
    },
    columnStyles: {
      0: { cellWidth: halfWidth * 0.56 },
      1: { cellWidth: halfWidth * 0.44, halign: 'right' },
    },
    didParseCell(data) {
      if (data.section === 'body' && data.row.index === incomeTotalRowIdx) {
        data.cell.styles.fillColor = [...PDF_BRAND.emeraldBg];
        data.cell.styles.textColor = [...PDF_BRAND.emeraldText];
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });
  const leftEndY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? tablesStartY + 170;

  autoTable(doc, {
    startY: tablesStartY,
    margin: { left: rightTableX, right: marginX },
    tableWidth: halfWidth,
    head: [['POTONGAN', 'NOMINAL (IDR)']],
    body: deductionRows,
    theme: 'grid',
    headStyles: {
      fillColor: [...PDF_BRAND.rose],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
      cellPadding: 7,
    },
    styles: {
      fontSize: 8.8,
      cellPadding: 6.5,
      textColor: [30, 41, 59],
      lineColor: [...PDF_BRAND.slate200],
      lineWidth: 0.5,
    },
    columnStyles: {
      0: { cellWidth: halfWidth * 0.56 },
      1: { cellWidth: halfWidth * 0.44, halign: 'right' },
    },
    didParseCell(data) {
      if (data.section === 'body' && data.row.index === deductionTotalRowIdx) {
        data.cell.styles.fillColor = [...PDF_BRAND.roseBg];
        data.cell.styles.textColor = [...PDF_BRAND.roseText];
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });
  const rightEndY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? tablesStartY + 170;

  let cursorY = Math.max(leftEndY, rightEndY) + 16;

  // Optional Manual Adjustment Note (clamped cleanly against page bottom)
  const manualNote = safePdfText(extractManualNote(slip.breakdown_detail));
  if (manualNote) {
    const noteLines = doc.splitTextToSize(`Catatan Penyesuaian: ${manualNote}`, contentWidth - 24).slice(0, 5);
    const noteBoxH = Math.max(30, noteLines.length * 12 + 16);
    doc.setFillColor(...PDF_BRAND.amberBg);
    doc.setDrawColor(...PDF_BRAND.amberBorder);
    doc.roundedRect(marginX, cursorY, contentWidth, noteBoxH, 5, 5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...PDF_BRAND.amberText);
    doc.text(noteLines, marginX + 12, cursorY + 18);
    cursorY += noteBoxH + 14;
  }

  // 5. Take-Home Pay Hero Box
  const heroH = 60;
  doc.setFillColor(...PDF_BRAND.navy);
  doc.roundedRect(marginX, cursorY, contentWidth, heroH, 6, 6, 'F');
  doc.setFillColor(...PDF_BRAND.cobalt);
  doc.rect(marginX, cursorY + 8, 5, heroH - 16, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(255, 255, 255);
  doc.text('GAJI BERSIH DITERIMA (TAKE-HOME PAY)', marginX + 18, cursorY + 25);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...PDF_BRAND.slate400);
  doc.text('Total Pendapatan dikurangi Total Potongan', marginX + 18, cursorY + 41);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(255, 255, 255);
  doc.text(safePdfText(formatRupiah(slip.net_salary_idr)), pageWidth - marginX - 16, cursorY + 37, {
    align: 'right',
  });

  // 6. Single Approval Signature Section (right-aligned; employee receipt signature removed per policy)
  let sigY = cursorY + heroH + 42;
  if (sigY + 96 > pageHeight - 46) {
    doc.addPage();
    sigY = 72;
  }
  const rightSigCenter = rightTableX + halfWidth / 2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...PDF_BRAND.slate700);
  doc.text('Disetujui oleh,', rightSigCenter, sigY, { align: 'center' });

  // Render global digital signature PNG/JPEG if provided on slip or local global cache
  const rawSigUrl = slip.signature_url?.trim() || slip.signer_signature_url?.trim() || '';
  const sigImage = SAFE_RASTER_DATA_URI_RE.test(rawSigUrl) ? rawSigUrl : null;
  if (sigImage) {
    try {
      const imgFormat = /^data:image\/jpe?g;/i.test(sigImage) ? 'JPEG' : 'PNG';
      doc.addImage(sigImage, imgFormat, rightSigCenter - 46, sigY + 6, 92, 40, undefined, 'FAST');
    } catch {
      // Fallback gracefully to blank signature line if image decoding fails
    }
  }

  doc.setDrawColor(...PDF_BRAND.slate400);
  doc.setLineWidth(0.6);
  doc.line(rightSigCenter - 78, sigY + 52, rightSigCenter + 78, sigY + 52);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...PDF_BRAND.navy);
  doc.text(safePdfText(slip.signer_name || 'HRD / Bagian Keuangan'), rightSigCenter, sigY + 66, {
    align: 'center',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...PDF_BRAND.slate500);
  doc.text(safePdfText(slip.signer_title || slip.satker_name), rightSigCenter, sigY + 78, {
    align: 'center',
  });

  // 7. Symmetrical Footer on every page
  const pageCount = doc.getNumberOfPages();
  const printedAt = formatPdfPrintedAt();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    const footerY = pageHeight - 30;
    doc.setDrawColor(...PDF_BRAND.slate200);
    doc.setLineWidth(0.6);
    doc.line(marginX, footerY - 12, pageWidth - marginX, footerY - 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...PDF_BRAND.slate500);
    doc.text(`Dicetak pada ${printedAt}`, marginX, footerY);
    doc.text('Dokumen Slip Gaji Digital - Yudha Nusantara HRIS', pageWidth - marginX, footerY, {
      align: 'right',
    });
  }

  const safePeriod = `${slip.period_year}-${String(slip.period_month).padStart(2, '0')}`;
  const safeCode = (slip.employee_code || slip.employee_name).replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `slip-gaji-${safeCode}-${safePeriod}.pdf`;
  savePdfViaBlob(doc, filename);
  return filename;
}
