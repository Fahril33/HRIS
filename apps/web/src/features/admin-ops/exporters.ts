import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTableImport from 'jspdf-autotable';

const autoTable =
  typeof autoTableImport === 'function'
    ? autoTableImport
    : (autoTableImport as unknown as { default: typeof autoTableImport }).default;
import { ATTENDANCE_STATUS_LABELS, DEFAULT_TIMEZONE, type Region } from '@hris/shared';
import {
  downloadBlob,
  formatAttendanceStatusLabel,
  formatDateShort,
  formatEmployeeIdentityCode,
  formatTimeOnly,
} from './format';
import { ATTENDANCE_SHORT_CODE, type AttendanceWithRelations, type EmployeeWithRelations } from './types';

export interface DailyExportMeta {
  title: string;
  regionLabel: string;
  periodLabel: string;
  regionsMap: Map<string, Region>;
}

export async function exportDailyAttendanceToExcel(
  rows: AttendanceWithRelations[],
  meta: DailyExportMeta,
  fileName: string,
): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'AbsensiPro HRIS';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Log Absensi');
  sheet.addRow([meta.title]);
  sheet.addRow([`Wilayah: ${meta.regionLabel}`, '', `Periode: ${meta.periodLabel}`]);
  sheet.addRow([]);

  sheet.getRow(1).font = { bold: true, size: 14 };
  sheet.getRow(2).font = { size: 10, color: { argb: 'FF475569' } };

  const headers = [
    'NIK',
    'Nama Karyawan',
    'Jabatan',
    'Tanggal',
    'Wilayah',
    'Titik Penempatan',
    'Shift',
    'Jam Masuk',
    'Jam Pulang',
    'Telat (Menit)',
    'Pulang Cepat (Menit)',
    'Luar Radius',
    'Status',
    'Catatan',
  ];

  const headerRow = sheet.addRow(headers);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F172A' },
  };

  for (const row of rows) {
    const region = meta.regionsMap.get(row.region_id);
    const tz = region?.timezone ?? DEFAULT_TIMEZONE;
    sheet.addRow([
      row.employee?.employee_code ?? '-',
      row.employee?.full_name ?? '-',
      row.employee?.position ?? '-',
      row.attendance_date,
      region?.name ?? '-',
      row.work_location?.name ?? '-',
      row.shift?.name ?? '-',
      formatTimeOnly(row.clock_in_at, tz),
      formatTimeOnly(row.clock_out_at, tz),
      row.late_minutes,
      row.early_leave_minutes,
      row.is_outside_radius ? 'Ya' : 'Tidak',
      ATTENDANCE_STATUS_LABELS[row.status],
      row.notes ?? '',
    ]);
  }

  sheet.columns.forEach((col, idx) => {
    col.width = idx === 1 || idx === 5 ? 24 : idx === 13 ? 30 : 15;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    fileName,
  );
}

export function exportDailyAttendanceToPdf(
  rows: AttendanceWithRelations[],
  meta: DailyExportMeta,
  fileName: string,
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(meta.title, 14, 15);

  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(`Wilayah: ${meta.regionLabel}   |   Periode: ${meta.periodLabel}   |   Total Data: ${rows.length}`, 14, 21);

  autoTable(doc, {
    startY: 26,
    head: [['NIK', 'Nama', 'Tanggal', 'Site', 'Shift', 'Masuk', 'Pulang', 'Telat', 'Radius', 'Status']],
    body: rows.map((row) => {
      const region = meta.regionsMap.get(row.region_id);
      const tz = region?.timezone ?? DEFAULT_TIMEZONE;
      return [
        row.employee?.employee_code ?? '-',
        row.employee?.full_name ?? '-',
        formatDateShort(row.attendance_date),
        row.work_location?.name ?? '-',
        row.shift?.name ?? '-',
        formatTimeOnly(row.clock_in_at, tz),
        formatTimeOnly(row.clock_out_at, tz),
        row.late_minutes > 0 ? `${row.late_minutes}m` : '-',
        row.is_outside_radius ? 'Luar' : 'Dalam',
        formatAttendanceStatusLabel(row.status, row.late_minutes),
      ];
    }),
    styles: { fontSize: 8, cellPadding: 2.2 },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  doc.save(fileName);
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

export async function exportMonthlyMatrixToExcel(
  matrixRows: MonthlyMatrixRow[],
  daysInMonth: number,
  meta: DailyExportMeta,
  fileName: string,
): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'AbsensiPro HRIS';
  workbook.created = new Date();

  const summarySheet = workbook.addWorksheet('Rekap Bulanan');
  summarySheet.addRow([meta.title]);
  summarySheet.addRow([`Wilayah: ${meta.regionLabel}`, '', `Periode: ${meta.periodLabel}`]);
  summarySheet.addRow([]);
  summarySheet.getRow(1).font = { bold: true, size: 14 };

  const summaryHeader = summarySheet.addRow([
    'NIK',
    'Nama Karyawan',
    'Wilayah',
    'Site',
    'Hadir',
    'Terlambat',
    'Izin / Cuti / Sakit',
    'Alpha / No Clock-Out',
    'Luar Radius',
    'Persentase Hadir (%)',
  ]);
  summaryHeader.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  summaryHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };

  for (const item of matrixRows) {
    summarySheet.addRow([
      formatEmployeeIdentityCode(item.employee, '-'),
      item.employee.full_name,
      item.employee.region?.name ?? item.employee.satker?.name ?? '-',
      item.employee.satker?.name ?? item.employee.work_location?.name ?? '-',
      item.present,
      item.late,
      item.leaveOrPermit,
      item.alpha,
      item.outsideRadius,
      item.attendanceRatePct,
    ]);
  }
  summarySheet.columns.forEach((col, i) => {
    col.width = i === 1 || i === 3 ? 24 : 16;
  });

  const gridSheet = workbook.addWorksheet('Matriks Harian');
  gridSheet.addRow([`${meta.title} — Matriks Harian (${meta.periodLabel})`]);
  gridSheet.addRow([]);
  const dayNumbers = Array.from({ length: daysInMonth }, (_, i) => String(i + 1));
  const gridHeader = gridSheet.addRow(['NIK', 'Nama Karyawan', ...dayNumbers]);
  gridHeader.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  gridHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };

  for (const item of matrixRows) {
    const dayCodes = Array.from({ length: daysInMonth }, (_, i) => {
      const att = item.byDay[i + 1];
      return att ? ATTENDANCE_SHORT_CODE[att.status] : '-';
    });
    gridSheet.addRow([formatEmployeeIdentityCode(item.employee, '-'), item.employee.full_name, ...dayCodes]);
  }
  gridSheet.getColumn(1).width = 16;
  gridSheet.getColumn(2).width = 24;
  for (let d = 3; d <= daysInMonth + 2; d++) {
    gridSheet.getColumn(d).width = 5;
  }

  const buffer = await workbook.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    fileName,
  );
}

export function exportMonthlyMatrixToPdf(
  matrixRows: MonthlyMatrixRow[],
  meta: DailyExportMeta,
  fileName: string,
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(meta.title, 14, 15);

  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(`Wilayah: ${meta.regionLabel}   |   Periode: ${meta.periodLabel}   |   Karyawan: ${matrixRows.length}`, 14, 21);

  autoTable(doc, {
    startY: 26,
    head: [['NIK', 'Nama Karyawan', 'Site', 'Hadir', 'Terlambat', 'Izin/Cuti/Sakit', 'Alpha', 'Luar Radius', 'Kehadiran']],
    body: matrixRows.map((item) => [
      formatEmployeeIdentityCode(item.employee, '-'),
      item.employee.full_name,
      item.employee.satker?.name ?? item.employee.work_location?.name ?? '-',
      String(item.present),
      String(item.late),
      String(item.leaveOrPermit),
      String(item.alpha),
      String(item.outsideRadius),
      `${item.attendanceRatePct.toFixed(1)}%`,
    ]),
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  doc.save(fileName);
}
