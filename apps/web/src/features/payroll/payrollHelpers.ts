import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTableImport from 'jspdf-autotable';
import type { Payslip } from '@hris/shared';
import { formatPeriodLabel, formatRupiah } from '@/features/admin-hr/formatters';

const autoTable =
  typeof autoTableImport === 'function'
    ? autoTableImport
    : (autoTableImport as unknown as { default: typeof autoTableImport }).default;

/**
 * Generates an Excel (.xlsx) template matching `hris-attendance-api/internal/modules/compensation/import.go`.
 * Sheet name MUST be `COMPENSATION` and column positions 1..10 are fixed.
 */
export async function downloadCompensationTemplateXlsx(): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('COMPENSATION');

  ws.columns = [
    { header: 'NIK', key: 'nik', width: 20 },
    { header: 'Kode Karyawan', key: 'code', width: 16 },
    { header: 'Email', key: 'email', width: 26 },
    { header: 'Gaji Pokok (IDR)', key: 'base_salary', width: 18 },
    { header: 'Tunjangan Tetap (IDR)', key: 'allowance', width: 22 },
    { header: 'BPJS Kes Karyawan (IDR)', key: 'bpjs_kes_emp', width: 24 },
    { header: 'BPJS Kes Perusahaan (IDR)', key: 'bpjs_kes_cmp', width: 26 },
    { header: 'BPJS TK Karyawan (IDR)', key: 'bpjs_tk_emp', width: 24 },
    { header: 'BPJS TK Perusahaan (IDR)', key: 'bpjs_tk_cmp', width: 25 },
    { header: 'Berlaku Sejak (YYYY-MM-DD)', key: 'effective_from', width: 26 },
  ];

  ws.getRow(1).font = { bold: true };
  ws.addRow({
    nik: '7271010101950001',
    code: 'PLU-001',
    email: 'contoh@company.test',
    base_salary: 3500000,
    allowance: 500000,
    bpjs_kes_emp: 35000,
    bpjs_kes_cmp: 140000,
    bpjs_tk_emp: 70000,
    bpjs_tk_cmp: 150000,
    effective_from: new Date().toISOString().slice(0, 10),
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = 'template-import-kompensasi.xlsx';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
}

export function extractManualNote(detail: Record<string, unknown> | undefined): string {
  if (!detail) return '';
  const raw = detail.manual_note ?? detail.note ?? detail.notes;
  return typeof raw === 'string' ? raw : '';
}

/**
 * Renders a V2 Payslip into a clean A4 PDF using jsPDF (client-side fallback until
 * GET /payslips/{id}/pdf is available on the backend).
 */
export function downloadPayslipPdfV2(slip: Payslip): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const periodLabel = formatPeriodLabel(slip.period_month, slip.period_year);

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 84, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text('Yudha Nusantara — Slip Gaji Karyawan', 40, 36);
  doc.setFontSize(10);
  doc.text(
    `Periode: ${periodLabel} (${slip.period_start_date} s.d. ${slip.period_end_date}) • Status: ${slip.is_published ? 'TERBIT' : 'DRAFT'}`,
    40,
    56,
  );

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.text(`Nama Karyawan : ${slip.employee_name}`, 40, 110);
  doc.text(`Kode / NIK    : ${slip.employee_code ?? '-'}`, 40, 126);
  doc.text(`Jabatan       : ${slip.position_name ?? '-'}`, 40, 142);
  doc.text(`Satker        : ${slip.satker_name}`, 40, 158);

  autoTable(doc, {
    startY: 174,
    head: [['Hadir', 'Terlambat', 'Cuti', 'Sakit', 'Alpha']],
    body: [[
      `${slip.total_present_days} hr`,
      `${slip.total_late_count} kali`,
      `${slip.total_leave_days} hr`,
      `${slip.total_sick_days} hr`,
      `${slip.total_absent_days} hr`,
    ]],
    theme: 'grid',
    headStyles: { fillColor: [30, 64, 175], textColor: [255, 255, 255] },
    styles: { fontSize: 9, halign: 'center', cellPadding: 5 },
  });

  const gross = slip.base_salary_idr + slip.allowance_idr;
  const afterSummaryY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 225;

  autoTable(doc, {
    startY: afterSummaryY + 14,
    head: [['Pendapatan', 'Nominal (IDR)']],
    body: [
      ['Gaji Pokok', formatRupiah(slip.base_salary_idr)],
      ['Tunjangan Tetap', formatRupiah(slip.allowance_idr)],
      ['Total Pendapatan', formatRupiah(gross)],
    ],
    theme: 'grid',
    headStyles: { fillColor: [16, 126, 90], textColor: [255, 255, 255] },
    styles: { fontSize: 9.5, cellPadding: 6 },
    columnStyles: { 1: { halign: 'right' } },
  });

  const totalDeduction =
    slip.late_deduction_idr +
    slip.absent_deduction_idr +
    slip.bpjs_kesehatan_employee_idr +
    slip.bpjs_tk_employee_idr +
    slip.other_deductions_idr;
  const afterEarningsY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 330;

  const manualNote = extractManualNote(slip.breakdown_detail);
  autoTable(doc, {
    startY: afterEarningsY + 14,
    head: [['Potongan', 'Nominal (IDR)']],
    body: [
      ['Denda Keterlambatan', formatRupiah(-slip.late_deduction_idr)],
      ['Potongan Alpha', formatRupiah(-slip.absent_deduction_idr)],
      ['BPJS Kesehatan (Karyawan)', formatRupiah(-slip.bpjs_kesehatan_employee_idr)],
      ['BPJS Ketenagakerjaan (Karyawan)', formatRupiah(-slip.bpjs_tk_employee_idr)],
      [
        manualNote ? `Potongan Lainnya (${manualNote})` : 'Potongan Lainnya',
        formatRupiah(-slip.other_deductions_idr),
      ],
      ['Total Potongan', formatRupiah(-totalDeduction)],
    ],
    theme: 'grid',
    headStyles: { fillColor: [217, 38, 56], textColor: [255, 255, 255] },
    styles: { fontSize: 9.5, cellPadding: 6 },
    columnStyles: { 1: { halign: 'right' } },
  });

  const afterDeductionsY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 510;
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(40, afterDeductionsY + 16, pageWidth - 80, 44, 6, 6, 'F');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Gaji Bersih Diterima (Take-Home Pay)', 54, afterDeductionsY + 42);
  doc.setFontSize(13);
  doc.text(formatRupiah(slip.net_salary_idr), pageWidth - 54, afterDeductionsY + 42, {
    align: 'right',
  });

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Dicetak pada ${new Date().toLocaleString('id-ID')} • Dokumen ringkasan slip gaji digital.`,
    40,
    afterDeductionsY + 80,
  );

  const safePeriod = `${slip.period_year}-${String(slip.period_month).padStart(2, '0')}`;
  const safeCode = (slip.employee_code || slip.employee_name).replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`Slip-Gaji-${safeCode}-${safePeriod}.pdf`);
}
