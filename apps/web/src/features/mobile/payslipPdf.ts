import { jsPDF } from 'jspdf';
import autoTableImport from 'jspdf-autotable';

const autoTable =
  typeof autoTableImport === 'function'
    ? autoTableImport
    : (autoTableImport as unknown as { default: typeof autoTableImport }).default;
import { DEDUCTION_CATEGORY_LABELS } from '@hris/shared';
import { formatMonthYear, formatRupiah, parseDeductionBreakdown } from './formatters';
import type { AuthMeProfile, MonthlyDeductionRecord } from './types';

export function downloadEmployeePayslipPdf(params: {
  profile: AuthMeProfile;
  month: number;
  year: number;
  deduction: MonthlyDeductionRecord | null;
  approvedOvertimeHours: number;
}): void {
  const { profile, month, year, deduction, approvedOvertimeHours } = params;
  const periodLabel = formatMonthYear(month, year);
  const baseSalary = profile.base_salary ?? 0;
  const autoDeduction = deduction ? Number(deduction.total_deduction_amount) : 0;
  const manualAdjustment = deduction ? Number(deduction.manual_adjustment) : 0;
  const totalDeduction = Math.max(0, autoDeduction + manualAdjustment);
  const netPay = Math.max(0, baseSalary - totalDeduction);

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 86, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text('Yudha Nusantara HRIS — Slip Gaji Karyawan', 40, 38);
  doc.setFontSize(10);
  doc.text(`Periode: ${periodLabel} • Status: ${deduction ? 'Terbit (Finalized)' : 'Estimasi Belum Final'}`, 40, 58);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.text(`Nama Karyawan : ${profile.full_name}`, 40, 114);
  doc.text(`NIK           : ${profile.employee_code}`, 40, 130);
  doc.text(`Jabatan       : ${profile.position ?? '-'}`, 40, 146);
  doc.text(`Wilayah / Site: ${profile.region?.name ?? '-'} / ${profile.work_location?.name ?? 'Fleksibel'}`, 40, 162);

  const earningsRows: Array<[string, string]> = [
    ['Gaji Pokok', formatRupiah(baseSalary)],
    [
      `Lembur Disetujui (${approvedOvertimeHours} Jam)`,
      approvedOvertimeHours > 0 ? 'Tercatat di sistem' : '-',
    ],
  ];

  autoTable(doc, {
    startY: 184,
    head: [['Pendapatan', 'Keterangan / Nominal']],
    body: earningsRows,
    theme: 'grid',
    headStyles: { fillColor: [16, 185, 129], textColor: [255, 255, 255] },
    styles: { fontSize: 9.5, cellPadding: 6 },
    columnStyles: { 1: { halign: 'right' } },
  });

  const breakdown = deduction ? parseDeductionBreakdown(deduction.breakdown_json) : null;
  const deductionRows: Array<[string, string]> = [];

  if (breakdown && breakdown.items.length > 0) {
    for (const item of breakdown.items) {
      const catLabel = DEDUCTION_CATEGORY_LABELS[item.category] ?? item.rule_name;
      const qty =
        item.minutes > 0 ? `${item.occurrences}x (${item.minutes} menit)` : `${item.occurrences} hari`;
      deductionRows.push([`${catLabel} — ${item.rule_name} (${qty})`, formatRupiah(-Math.abs(item.amount))]);
    }
  } else {
    deductionRows.push(['Potongan Kehadiran (Telat/Alpha/Pulang Cepat)', formatRupiah(-Math.abs(autoDeduction))]);
  }

  if (manualAdjustment !== 0) {
    deductionRows.push([
      `Penyesuaian Manual / Kasbon${deduction?.adjustment_note ? ` (${deduction.adjustment_note})` : ''}`,
      formatRupiah(-manualAdjustment),
    ]);
  }

  deductionRows.push(['Total Potongan', formatRupiah(-totalDeduction)]);

  const afterEarningsY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 260;

  autoTable(doc, {
    startY: afterEarningsY + 16,
    head: [['Rincian Potongan', 'Nominal']],
    body: deductionRows,
    theme: 'grid',
    headStyles: { fillColor: [239, 68, 68], textColor: [255, 255, 255] },
    styles: { fontSize: 9.5, cellPadding: 6 },
    columnStyles: { 1: { halign: 'right' } },
  });

  const afterDeductionsY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 380;

  doc.setFillColor(241, 245, 249);
  doc.roundedRect(40, afterDeductionsY + 18, doc.internal.pageSize.getWidth() - 80, 46, 6, 6, 'F');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Gaji Bersih Diterima (Take-Home Pay)', 54, afterDeductionsY + 45);
  doc.setFontSize(13);
  doc.text(formatRupiah(netPay), doc.internal.pageSize.getWidth() - 54, afterDeductionsY + 45, { align: 'right' });

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Dicetak otomatis oleh Yudha Nusantara HRIS pada ${new Date().toLocaleString('id-ID')}. Dokumen ini sah sebagai ringkasan digital.`,
    40,
    afterDeductionsY + 86,
  );

  const safePeriod = `${year}-${String(month).padStart(2, '0')}`;
  doc.save(`Slip-Gaji-${profile.employee_code}-${safePeriod}.pdf`);
}
