import { jsPDF } from 'jspdf';
import { ATTENDANCE_STATUS_LABELS, DEFAULT_TIMEZONE, type Region } from '@hris/shared';
import { documentTable as autoTable } from '@/features/documents/table';
import {
  appendStyledSheet,
  createStyledWorkbook,
  downloadWorkbook,
} from '@/features/documents/excel';
import {
  PDF_BRAND,
  drawLandscapeReportHeader,
  formatPdfPrintedAt,
  safePdfText,
  savePdfViaBlob,
  stampPdfFooters,
} from '@/features/documents/pdfLayout';
import {
  formatAttendanceRadiusStatus,
  formatAttendanceReviewSummary,
  formatWorkModeLabel,
} from '@/features/admin-ops/attendanceAdapter';
import {
  formatAttendanceStatusLabel,
  formatDateShort,
  formatEmployeeIdentityCode,
  formatPositionLabel,
  formatTimeOnly,
} from '@/features/admin-ops/format';
import {
  ATTENDANCE_SHORT_CODE,
  type AttendanceWithRelations,
  type EmployeeWithRelations,
} from '@/features/admin-ops/types';

export interface DailyExportMeta {
  title: string;
  regionLabel: string;
  periodLabel: string;
  regionsMap: Map<string, Region>;
}

export interface MonthlyMatrixRow {
  employee: EmployeeWithRelations;
  present: number;
  late: number;
  leaveOrPermit: number;
  alpha: number;
  outsideRadius: number;
  attendanceRatePct: number;
  byDay: Record<number, AttendanceWithRelations>;
}

const MATRIX_LEGEND =
  'Keterangan Kode: H = Hadir | T = Terlambat | PC = Pulang Cepat | TP = Telat & Pulang Cepat | C = Cuti | S = Sakit | I = Izin | CB = Cuti Tidak Berbayar | A = Alpha | NA = Tidak Absen Pulang | L = Libur / Lepas Shift | O = Hari Off';

export async function exportDailyAttendanceToExcel(
  rows: AttendanceWithRelations[],
  meta: DailyExportMeta,
  fileName: string,
): Promise<void> {
  const wb = createStyledWorkbook();

  appendStyledSheet(wb, {
    name: 'Log Absensi',
    title: meta.title,
    subtitle: `Wilayah: ${meta.regionLabel}  |  Periode: ${meta.periodLabel}  |  Total Data: ${rows.length}  |  Diekspor: ${formatPdfPrintedAt()}`,
    columns: [
      { header: 'NIK / Kode', width: 22, format: 'text' },
      { header: 'Nama Karyawan', width: 24 },
      { header: 'Jabatan', width: 20 },
      { header: 'Tanggal', width: 14, align: 'center', format: 'text' },
      { header: 'Wilayah / Satker', width: 22 },
      { header: 'Titik Penempatan', width: 22 },
      { header: 'Shift', width: 18 },
      { header: 'Jam Masuk', width: 12, align: 'center', format: 'text' },
      { header: 'Jam Pulang', width: 12, align: 'center', format: 'text' },
      { header: 'Telat (Menit)', width: 14, format: 'integer' },
      { header: 'Pulang Cepat (Menit)', width: 18, format: 'integer' },
      { header: 'Mode Kerja', width: 14, align: 'center' },
      { header: 'Status Radius', width: 22, align: 'center' },
      { header: 'Status', width: 18 },
      { header: 'Catatan', width: 32, wrapText: true },
      { header: 'Tinjauan / Risiko', width: 28, wrapText: true },
    ],
    rows: rows.map((row) => {
      const region = meta.regionsMap.get(row.region_id);
      const tz = region?.timezone ?? DEFAULT_TIMEZONE;
      const reviewLabel =
        formatAttendanceReviewSummary(
          row.needs_review,
          row.risk_flags,
          row.reviewed_at,
          row.review_note,
        ) || '-';
      const hasClock = Boolean(row.clock_in_at || row.clock_out_at);
      const modeLabel = formatWorkModeLabel(row.work_mode) || (hasClock ? 'WFO' : '-');
      return [
        formatEmployeeIdentityCode(row.employee, '-'),
        row.employee?.full_name ?? '-',
        formatPositionLabel(row.employee?.position, '-'),
        row.attendance_date,
        region?.name ?? '-',
        row.work_location?.name ?? '-',
        row.shift?.name ?? '-',
        formatTimeOnly(row.clock_in_at, tz),
        formatTimeOnly(row.clock_out_at, tz),
        row.late_minutes ?? 0,
        row.early_leave_minutes ?? 0,
        modeLabel,
        formatAttendanceRadiusStatus(row, false),
        ATTENDANCE_STATUS_LABELS[row.status] ?? row.status,
        row.notes ?? '',
        reviewLabel,
      ];
    }),
    emptyMessage: 'Tidak ada data absensi pada filter dan periode yang dipilih.',
  });

  await downloadWorkbook(wb, fileName);
}

export function exportDailyAttendanceToPdf(
  rows: AttendanceWithRelations[],
  meta: DailyExportMeta,
  fileName: string,
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: safePdfText(meta.title), creator: 'Yudha Nusantara HRIS' });

  const startY = drawLandscapeReportHeader(doc, {
    title: meta.title,
    subtitle: `Wilayah: ${meta.regionLabel}  |  Periode: ${meta.periodLabel}`,
    rightMeta: `Total Data: ${rows.length} catatan`,
  });

  autoTable(doc, {
    startY,
    margin: { top: 14, bottom: 16, left: 14, right: 14 },
    head: [['NIK / Kode', 'Nama Karyawan', 'Tanggal', 'Satker / Site', 'Shift', 'Masuk', 'Pulang', 'Telat', 'Radius', 'Status']],
    body:
      rows.length > 0
        ? rows.map((row) => {
            const region = meta.regionsMap.get(row.region_id);
            const tz = region?.timezone ?? DEFAULT_TIMEZONE;
            const statusText = formatAttendanceStatusLabel(row.status, row.late_minutes);
            const reviewText = formatAttendanceReviewSummary(
              row.needs_review,
              row.risk_flags,
              row.reviewed_at,
              row.review_note,
            );
            return [
              formatEmployeeIdentityCode(row.employee, '-'),
              row.employee?.full_name ?? '-',
              formatDateShort(row.attendance_date),
              row.work_location?.name ?? region?.name ?? '-',
              row.shift?.name ?? '-',
              formatTimeOnly(row.clock_in_at, tz),
              formatTimeOnly(row.clock_out_at, tz),
              row.late_minutes > 0 ? `${row.late_minutes}m` : '-',
              formatAttendanceRadiusStatus(row, true),
              reviewText ? `${statusText} [${reviewText}]` : statusText,
            ];
          })
        : [['', 'Tidak ada data absensi pada filter dan periode yang dipilih.', '', '', '', '', '', '', '', '']],
    styles: {
      fontSize: 8,
      cellPadding: 2.2,
      textColor: [30, 41, 59],
      lineColor: [...PDF_BRAND.slate200],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [...PDF_BRAND.navy],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: { fillColor: [...PDF_BRAND.slate50] },
    columnStyles: {
      5: { halign: 'center' },
      6: { halign: 'center' },
      7: { halign: 'center' },
      8: { halign: 'center' },
    },
  });

  stampPdfFooters(doc, { unit: 'mm' });
  savePdfViaBlob(doc, fileName);
}

export async function exportMonthlyMatrixToExcel(
  matrixRows: MonthlyMatrixRow[],
  daysInMonth: number,
  meta: DailyExportMeta,
  fileName: string,
): Promise<void> {
  const wb = createStyledWorkbook();

  const totals = matrixRows.reduce(
    (acc, r) => ({
      present: acc.present + r.present,
      late: acc.late + r.late,
      leaveOrPermit: acc.leaveOrPermit + r.leaveOrPermit,
      alpha: acc.alpha + r.alpha,
      outsideRadius: acc.outsideRadius + r.outsideRadius,
      rateSum: acc.rateSum + r.attendanceRatePct,
    }),
    { present: 0, late: 0, leaveOrPermit: 0, alpha: 0, outsideRadius: 0, rateSum: 0 },
  );
  const avgRate = matrixRows.length > 0 ? Number((totals.rateSum / matrixRows.length).toFixed(1)) : 0;

  appendStyledSheet(wb, {
    name: 'Rekap Bulanan',
    title: meta.title,
    subtitle: `Wilayah: ${meta.regionLabel}  |  Periode: ${meta.periodLabel}  |  Karyawan: ${matrixRows.length}  |  Diekspor: ${formatPdfPrintedAt()}`,
    columns: [
      { header: 'NIK / Kode', width: 22, format: 'text' },
      { header: 'Nama Karyawan', width: 26 },
      { header: 'Wilayah', width: 22 },
      { header: 'Satker / Site', width: 22 },
      { header: 'Hadir', width: 11, format: 'integer' },
      { header: 'Terlambat', width: 12, format: 'integer' },
      { header: 'Izin / Cuti / Sakit', width: 18, format: 'integer' },
      { header: 'Alpha / No Clock-Out', width: 20, format: 'integer' },
      { header: 'Luar Radius', width: 13, format: 'integer' },
      { header: 'Kehadiran (%)', width: 15, format: 'percent' },
    ],
    rows: matrixRows.map((item) => [
      formatEmployeeIdentityCode(item.employee, '-'),
      item.employee.full_name,
      item.employee.region?.name ?? item.employee.satker?.name ?? '-',
      item.employee.satker?.name ?? item.employee.work_location?.name ?? '-',
      item.present,
      item.late,
      item.leaveOrPermit,
      item.alpha,
      item.outsideRadius,
      Number(item.attendanceRatePct.toFixed(1)),
    ]),
    totalRow:
      matrixRows.length > 0
        ? [
            'TOTAL / RATA-RATA',
            `${matrixRows.length} Karyawan`,
            '',
            '',
            totals.present,
            totals.late,
            totals.leaveOrPermit,
            totals.alpha,
            totals.outsideRadius,
            avgRate,
          ]
        : undefined,
    emptyMessage: 'Tidak ada data rekap bulanan pada filter dan periode yang dipilih.',
  });

  const dayColumns = Array.from({ length: daysInMonth }, (_, i) => ({
    header: String(i + 1),
    width: 5.5,
    align: 'center' as const,
    format: 'text' as const,
  }));

  appendStyledSheet(wb, {
    name: 'Matriks Harian',
    title: `${meta.title} - Matriks Harian`,
    subtitle: `Wilayah: ${meta.regionLabel}  |  Periode: ${meta.periodLabel}`,
    columns: [
      { header: 'NIK / Kode', width: 22, format: 'text' },
      { header: 'Nama Karyawan', width: 26 },
      ...dayColumns,
    ],
    rows: matrixRows.map((item) => {
      const dayCodes = Array.from({ length: daysInMonth }, (_, i) => {
        const att = item.byDay[i + 1];
        return att ? (ATTENDANCE_SHORT_CODE[att.status] ?? '-') : '-';
      });
      return [formatEmployeeIdentityCode(item.employee, '-'), item.employee.full_name, ...dayCodes];
    }),
    emptyMessage: 'Tidak ada data matriks harian pada periode ini.',
    footnotes: [MATRIX_LEGEND],
    autoFilter: false,
  });

  await downloadWorkbook(wb, fileName);
}

export function exportMonthlyMatrixToPdf(
  matrixRows: MonthlyMatrixRow[],
  meta: DailyExportMeta,
  fileName: string,
  daysInMonth?: number,
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: safePdfText(meta.title), creator: 'Yudha Nusantara HRIS' });

  const startY = drawLandscapeReportHeader(doc, {
    title: meta.title,
    subtitle: `Wilayah: ${meta.regionLabel}  |  Periode: ${meta.periodLabel}`,
    rightMeta: `Total: ${matrixRows.length} karyawan`,
  });

  autoTable(doc, {
    startY,
    margin: { top: 14, bottom: 16, left: 14, right: 14 },
    head: [['NIK / Kode', 'Nama Karyawan', 'Satker / Site', 'Hadir', 'Terlambat', 'Izin/Cuti/Sakit', 'Alpha', 'Luar Radius', 'Kehadiran']],
    body:
      matrixRows.length > 0
        ? matrixRows.map((item) => [
            formatEmployeeIdentityCode(item.employee, '-'),
            item.employee.full_name,
            item.employee.satker?.name ?? item.employee.work_location?.name ?? '-',
            String(item.present),
            String(item.late),
            String(item.leaveOrPermit),
            String(item.alpha),
            String(item.outsideRadius),
            `${item.attendanceRatePct.toFixed(1)}%`,
          ])
        : [['', 'Tidak ada data rekap bulanan pada filter dan periode yang dipilih.', '', '', '', '', '', '', '']],
    styles: {
      fontSize: 8.2,
      cellPadding: 2.4,
      textColor: [30, 41, 59],
      lineColor: [...PDF_BRAND.slate200],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [...PDF_BRAND.navy],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: { fillColor: [...PDF_BRAND.slate50] },
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right', fontStyle: 'bold' },
    },
  });

  if (daysInMonth && matrixRows.length) {
    for (let first = 1; first <= daysInMonth; first += 16) {
      const last = Math.min(daysInMonth, first + 15);
      const days = Array.from({ length: last - first + 1 }, (_, i) => first + i);
      doc.addPage();
      const matrixStartY = drawLandscapeReportHeader(doc, {
        title: `Matriks Kehadiran Harian (Tgl ${first} - ${last})`,
        subtitle: `Wilayah: ${meta.regionLabel}  |  Periode: ${meta.periodLabel}`,
        rightMeta: `Total: ${matrixRows.length} karyawan`,
      });
      autoTable(doc, {
        startY: matrixStartY,
        margin: { top: 14, bottom: 20, left: 14, right: 14 },
        head: [['NIK / Kode', 'Nama Karyawan', ...days.map(String)]],
        body: matrixRows.map(({ employee, byDay }) => [
          formatEmployeeIdentityCode(employee, '-'),
          employee.full_name,
          ...days.map((day) => {
            const entry = byDay[day];
            return entry ? (ATTENDANCE_SHORT_CODE[entry.status] ?? '-') : '-';
          }),
        ]),
        columnStyles: {
          0: { cellWidth: 38 },
          1: { cellWidth: 46 },
        },
        styles: {
          fontSize: 7.8,
          cellPadding: 1.6,
          halign: 'center',
          textColor: [30, 41, 59],
          lineColor: [...PDF_BRAND.slate200],
          lineWidth: 0.2,
        },
        headStyles: {
          fillColor: [...PDF_BRAND.navy],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
        },
        alternateRowStyles: { fillColor: [...PDF_BRAND.slate50] },
        didParseCell(data) {
          if (data.section === 'body' && (data.column.index === 0 || data.column.index === 1)) {
            data.cell.styles.halign = 'left';
          }
        },
      });
    }
  }

  stampPdfFooters(doc, { unit: 'mm' });
  savePdfViaBlob(doc, fileName);
}
