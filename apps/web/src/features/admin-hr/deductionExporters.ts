import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTableImport from 'jspdf-autotable';

const autoTable =
  typeof autoTableImport === 'function'
    ? autoTableImport
    : (autoTableImport as unknown as { default: typeof autoTableImport }).default;
import {
  DEDUCTION_CALC_TYPE_LABELS,
  DEDUCTION_CATEGORY_LABELS,
  DeductionBreakdownSchema,
  type DeductionBreakdown,
} from '@hris/shared';
import { formatDateTimeId, formatPeriodLabel, formatRupiah } from './formatters';
import type { MonthlyDeductionWithRelations } from './types';

export function parseDeductionBreakdown(raw: unknown): DeductionBreakdown | null {
  const parsed = DeductionBreakdownSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function computeFinalDeduction(row: Pick<MonthlyDeductionWithRelations, 'total_deduction_amount' | 'manual_adjustment'>): number {
  return Math.max(0, Number(row.total_deduction_amount ?? 0) + Number(row.manual_adjustment ?? 0));
}

export function computeTakeHomePay(row: MonthlyDeductionWithRelations): {
  baseSalary: number;
  hasBaseSalary: boolean;
  finalDeduction: number;
  estimatedTakeHome: number;
} {
  const rawBase = row.employee?.base_salary;
  const hasBaseSalary = rawBase !== null && rawBase !== undefined && Number.isFinite(Number(rawBase));
  const baseSalary = hasBaseSalary ? Number(rawBase) : 0;
  const finalDeduction = computeFinalDeduction(row);
  const estimatedTakeHome = hasBaseSalary ? Math.max(0, baseSalary - finalDeduction) : 0;
  return { baseSalary, hasBaseSalary, finalDeduction, estimatedTakeHome };
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportDeductionsToXlsx(
  rows: MonthlyDeductionWithRelations[],
  opts: { periodMonth: number; periodYear: number; regionName: string },
): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'AbsensiPro HRIS';
  workbook.created = new Date();

  const periodLabel = formatPeriodLabel(opts.periodMonth, opts.periodYear);
  const sheet = workbook.addWorksheet('Rekap Potongan');

  sheet.mergeCells('A1:L1');
  const titleCell = sheet.getCell('A1');
  titleCell.value = `Rekap Potongan Bulanan — ${periodLabel}`;
  titleCell.font = { bold: true, size: 14, color: { argb: 'FF0F172A' } };

  sheet.mergeCells('A2:L2');
  const subCell = sheet.getCell('A2');
  subCell.value = `Wilayah: ${opts.regionName} • Diekspor pada: ${formatDateTimeId(new Date().toISOString())}`;
  subCell.font = { size: 10, color: { argb: 'FF475569' } };

  const headers = [
    'NIK',
    'Nama Karyawan',
    'Jabatan',
    'Wilayah',
    'Hari Kerja',
    'Alpha',
    'Telat (Menit)',
    'Pulang Cepat (Menit)',
    'Tdk Absen Pulang',
    'Potongan Sistem (Rp)',
    'Penyesuaian Manual (Rp)',
    'Total Potongan Final (Rp)',
    'Catatan Penyesuaian',
    'Status',
  ];

  const headerRow = sheet.getRow(4);
  headerRow.values = headers;
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F172A' },
  };
  headerRow.alignment = { vertical: 'middle', horizontal: 'left' };
  headerRow.height = 24;

  let grandTotal = 0;
  rows.forEach((row, index) => {
    const finalAmount = computeFinalDeduction(row);
    grandTotal += finalAmount;
    const excelRow = sheet.getRow(5 + index);
    excelRow.values = [
      row.employee?.employee_code ?? '—',
      row.employee?.full_name ?? '—',
      row.employee?.position ?? '—',
      row.region?.name ?? '—',
      row.working_days_basis,
      row.total_alpha,
      row.total_late_minutes,
      row.total_early_leave_minutes,
      row.total_no_clock_out,
      Number(row.total_deduction_amount ?? 0),
      Number(row.manual_adjustment ?? 0),
      finalAmount,
      row.adjustment_note ?? '',
      row.status === 'finalized' ? 'Finalized' : 'Draft',
    ];
    excelRow.getCell(10).numFmt = '"Rp "#,##0';
    excelRow.getCell(11).numFmt = '"Rp "#,##0;-"Rp "#,##0;"Rp "0';
    excelRow.getCell(12).numFmt = '"Rp "#,##0';
    excelRow.getCell(12).font = { bold: true };
  });

  const totalRowIdx = 5 + rows.length;
  const totalRow = sheet.getRow(totalRowIdx);
  totalRow.getCell(1).value = 'TOTAL';
  totalRow.getCell(1).font = { bold: true };
  totalRow.getCell(12).value = grandTotal;
  totalRow.getCell(12).numFmt = '"Rp "#,##0';
  totalRow.getCell(12).font = { bold: true };

  const colWidths = [16, 26, 20, 22, 12, 10, 14, 20, 18, 22, 22, 24, 30, 12];
  colWidths.forEach((width, idx) => {
    sheet.getColumn(idx + 1).width = width;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const slugRegion = opts.regionName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  triggerBlobDownload(
    blob,
    `rekap-potongan-${opts.periodYear}-${String(opts.periodMonth).padStart(2, '0')}-${slugRegion}.xlsx`,
  );
}

export function exportDeductionsToPdf(
  rows: MonthlyDeductionWithRelations[],
  opts: { periodMonth: number; periodYear: number; regionName: string },
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const periodLabel = formatPeriodLabel(opts.periodMonth, opts.periodYear);

  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(`Rekap Potongan Bulanan — ${periodLabel}`, 14, 16);

  doc.setFontSize(9.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Wilayah: ${opts.regionName}  |  Jumlah Data: ${rows.length} karyawan  |  Dicetak: ${formatDateTimeId(new Date().toISOString())}`,
    14,
    22,
  );

  const totalFinal = rows.reduce((sum, r) => sum + computeFinalDeduction(r), 0);

  autoTable(doc, {
    startY: 27,
    head: [
      [
        'NIK',
        'Nama Karyawan',
        'Wilayah',
        'Alpha',
        'Telat (m)',
        'Pulang Cepat',
        'Pot. Sistem',
        'Penyesuaian',
        'Total Potongan',
        'Status',
      ],
    ],
    body: rows.map((row) => [
      row.employee?.employee_code ?? '—',
      row.employee?.full_name ?? '—',
      row.region?.name ?? '—',
      String(row.total_alpha),
      String(row.total_late_minutes),
      String(row.total_early_leave_minutes),
      formatRupiah(row.total_deduction_amount),
      formatRupiah(row.manual_adjustment, { signed: true }),
      formatRupiah(computeFinalDeduction(row)),
      row.status === 'finalized' ? 'Finalized' : 'Draft',
    ]),
    foot: [
      [
        'TOTAL',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        formatRupiah(totalFinal),
        '',
      ],
    ],
    styles: {
      fontSize: 8.5,
      cellPadding: 2.5,
      textColor: [15, 23, 42],
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
    },
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right' },
    },
  });

  const slugRegion = opts.regionName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  doc.save(`rekap-potongan-${opts.periodYear}-${String(opts.periodMonth).padStart(2, '0')}-${slugRegion}.pdf`);
}

export function exportPayslipToPdf(row: MonthlyDeductionWithRelations): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const periodLabel = formatPeriodLabel(row.period_month, row.period_year);
  const { baseSalary, hasBaseSalary, finalDeduction, estimatedTakeHome } = computeTakeHomePay(row);
  const breakdown = parseDeductionBreakdown(row.breakdown_json);

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 210, 30, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text('AbsensiPro HRIS — Slip Gaji Karyawan', 14, 14);
  doc.setFontSize(10);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Periode: ${periodLabel}  |  Status: ${row.status === 'finalized' ? 'TERBIT (FINALIZED)' : 'DRAFT'}`,
    14,
    22,
  );

  // Employee Identity
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  const empName = row.employee?.full_name ?? 'Karyawan';
  const empCode = row.employee?.employee_code ?? '—';
  const empPos = row.employee?.position ?? '—';
  const regionName = row.region?.name ?? '—';

  autoTable(doc, {
    startY: 36,
    theme: 'plain',
    body: [
      ['Nama Karyawan', empName, 'Wilayah', regionName],
      ['NIK / Kode', empCode, 'Jabatan', empPos],
      ['Basis Hari Kerja', `${row.working_days_basis} hari`, 'Gaji Harian Basis', breakdown ? formatRupiah(breakdown.daily_rate) : '—'],
    ],
    styles: { fontSize: 9.5, cellPadding: 2 },
    columnStyles: {
      0: { fontStyle: 'bold', textColor: [100, 116, 139], cellWidth: 35 },
      1: { cellWidth: 60 },
      2: { fontStyle: 'bold', textColor: [100, 116, 139], cellWidth: 35 },
      3: { cellWidth: 52 },
    },
  });

  const afterIdentityY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 68) + 6;

  // Earnings & Deductions Breakdown Table
  const tableBody: string[][] = [
    ['Gaji Pokok Bulanan', hasBaseSalary ? formatRupiah(baseSalary) : 'Belum diatur'],
  ];

  if (breakdown && breakdown.items.length > 0) {
    breakdown.items.forEach((item) => {
      const catLabel = DEDUCTION_CATEGORY_LABELS[item.category] ?? item.category;
      const calcLabel = DEDUCTION_CALC_TYPE_LABELS[item.calc_type] ?? item.calc_type;
      const detail =
        item.minutes > 0
          ? `${item.occurrences}x (${item.minutes} menit • ${calcLabel})`
          : `${item.occurrences}x (${calcLabel})`;
      tableBody.push([`Potongan ${catLabel} — ${item.rule_name} (${detail})`, `-${formatRupiah(item.amount)}`]);
    });
  } else {
    tableBody.push(['Potongan Kehadiran Sistem', row.total_deduction_amount > 0 ? `-${formatRupiah(row.total_deduction_amount)}` : 'Rp 0']);
  }

  if (Number(row.manual_adjustment) !== 0) {
    const adjNote = row.adjustment_note ? ` (${row.adjustment_note})` : '';
    const adjVal = Number(row.manual_adjustment);
    tableBody.push([
      `Penyesuaian Manual${adjNote}`,
      adjVal > 0 ? `-${formatRupiah(adjVal)}` : `+${formatRupiah(Math.abs(adjVal))}`,
    ]);
  }

  tableBody.push(['Potongan Kasbon', 'Belum aktif di sistem (Rp 0)']);

  autoTable(doc, {
    startY: afterIdentityY,
    head: [['Komponen Penghasilan & Potongan', 'Nominal']],
    body: tableBody,
    foot: [
      ['Total Potongan', `-${formatRupiah(finalDeduction)}`],
      [
        'Estimasi Gaji Bersih (Take-Home Pay)',
        hasBaseSalary ? formatRupiah(estimatedTakeHome) : 'Gaji pokok belum diisi',
      ],
    ],
    styles: { fontSize: 9.5, cellPadding: 3 },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    footStyles: { fillColor: [239, 246, 255], textColor: [30, 64, 175], fontStyle: 'bold' },
    columnStyles: {
      1: { halign: 'right', cellWidth: 55 },
    },
  });

  const finalY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 150) + 10;

  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Dokumen ini dibuat otomatis oleh AbsensiPro HRIS pada ${formatDateTimeId(new Date().toISOString())}.`,
    14,
    finalY,
  );
  doc.text(
    'Catatan: Perhitungan berasal dari rekap potongan bulanan (monthly_deductions) dan gaji pokok profil karyawan.',
    14,
    finalY + 4.5,
  );

  doc.save(
    `slip-gaji-${empCode}-${row.period_year}-${String(row.period_month).padStart(2, '0')}.pdf`,
  );
}
