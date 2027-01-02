import { inflateSync } from 'node:zlib';
import ExcelJS from 'exceljs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Payslip, Region } from '@hris/shared';
import {
  XLSX_MIME_TYPE,
  sanitizeExcelCell,
  sanitizeSheetName,
} from '@/features/documents/excel';
import {
  exportDailyAttendanceToExcel,
  exportDailyAttendanceToPdf,
  exportMonthlyMatrixToExcel,
  exportMonthlyMatrixToPdf,
  type DailyExportMeta,
  type MonthlyMatrixRow,
} from '@/features/documents/attendanceReports';
import {
  createEmployeeImportTemplateBlob,
  downloadCompensationTemplateXlsx,
  downloadPayslipPdfV2,
  exportPayslipsToExcel,
} from '@/features/documents/payrollReports';
import type { AttendanceWithRelations } from '@/features/admin-ops/types';

function captureDispatchedDocuments() {
  const docs: Array<{ blob: Blob; name: string }> = [];
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<{ blob: Blob; name: string }>).detail;
    docs.push(detail);
  };
  window.addEventListener('hris-document-ready', listener);
  return {
    docs,
    cleanup: () => window.removeEventListener('hris-document-ready', listener),
  };
}

async function loadWorkbookFromBlob(blob: Blob): Promise<ExcelJS.Workbook> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  // Verify ZIP PK signature
  expect(bytes[0]).toBe(0x50);
  expect(bytes[1]).toBe(0x4b);
  expect(bytes[2]).toBe(0x03);
  expect(bytes[3]).toBe(0x04);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.buffer as ArrayBuffer);
  return wb;
}

describe('Document Exporters (Excel & PDF Audit)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('neutralizes Excel formula injection and coerces object values safely', () => {
    expect(sanitizeExcelCell('=CMD("calc")')).toBe(`'=CMD("calc")`);
    expect(sanitizeExcelCell('+1+1')).toBe(`'+1+1`);
    expect(sanitizeExcelCell('-SUM(A1:A5)')).toBe(`'-SUM(A1:A5)`);
    expect(sanitizeExcelCell('@evil')).toBe(`'@evil`);
    // Placeholders and numbers remain untouched
    expect(sanitizeExcelCell('-')).toBe('-');
    expect(sanitizeExcelCell('—')).toBe('—');
    expect(sanitizeExcelCell(4500000, 'currency')).toBe(4500000);
    // Nested position object extracts `.name` instead of corrupting XLSX or printing [object Object]
    expect(sanitizeExcelCell({ id: '1', code: 'DRV', name: 'Driver' })).toBe('Driver');
    expect(sanitizeSheetName('Rekap: [2026/12] * Panjang Sekali Namanya')).toBe(
      'Rekap 2026 12 Panjang Sekali Na',
    );
  });

  it('exports Payslips Excel including both Draft and Terbit with exact numeric totals', async () => {
    const captured = captureDispatchedDocuments();
    try {
      const slips: Payslip[] = [
        {
          id: '11111111-1111-4111-8111-111111111111',
          user_id: '22222222-2222-4222-8222-222222222222',
          employee_name: 'Nurul Aisyah Tentena',
          employee_code: '7271010101950001',
          position_name: 'Staf Operasional',
          satker_id: '33333333-3333-4333-8333-333333333333',
          satker_name: 'Pos Cabang Poso',
          period_year: 2026,
          period_month: 12,
          period_start_date: '2026-12-01',
          period_end_date: '2026-12-31',
          total_present_days: 20,
          total_late_count: 1,
          total_leave_days: 1,
          total_sick_days: 0,
          total_absent_days: 0,
          base_salary_idr: 4000000,
          allowance_idr: 600000,
          late_deduction_idr: 25000,
          absent_deduction_idr: 0,
          bpjs_kesehatan_employee_idr: 40000,
          bpjs_tk_employee_idr: 80000,
          other_deductions_idr: 50000,
          net_salary_idr: 4405000,
          is_published: false,
          breakdown_detail: { manual_note: '=Potongan seragam' },
        },
        {
          id: '11111111-1111-4111-8111-111111111112',
          user_id: '22222222-2222-4222-8222-222222222223',
          employee_name: 'Budi Palu',
          employee_code: 'PLU-002',
          position_name: 'Security',
          satker_id: '33333333-3333-4333-8333-333333333333',
          satker_name: 'Kantor Palu',
          period_year: 2026,
          period_month: 12,
          period_start_date: '2026-12-01',
          period_end_date: '2026-12-31',
          total_present_days: 22,
          total_late_count: 0,
          total_leave_days: 0,
          total_sick_days: 0,
          total_absent_days: 0,
          base_salary_idr: 3500000,
          allowance_idr: 400000,
          late_deduction_idr: 0,
          absent_deduction_idr: 0,
          bpjs_kesehatan_employee_idr: 35000,
          bpjs_tk_employee_idr: 70000,
          other_deductions_idr: 0,
          net_salary_idr: 3795000,
          is_published: true,
        },
      ];

      const filename = await exportPayslipsToExcel(slips, {
        periodMonth: 12,
        periodYear: 2026,
        satkerLabel: 'Semua Satker',
        statusLabel: 'Semua Status (Draft & Terbit)',
      });

      expect(filename).toBe('rekap-gaji-2026-12.xlsx');
      expect(captured.docs).toHaveLength(1);
      expect(captured.docs[0]!.blob.type).toBe(XLSX_MIME_TYPE);

      const wb = await loadWorkbookFromBlob(captured.docs[0]!.blob);
      const sheet = wb.getWorksheet('REKAP GAJI');
      expect(sheet).toBeDefined();

      // Row 1: title, Row 2: subtitle, Row 3: spacer, Row 4: header, Row 5..6: data, Row 7: TOTAL
      expect(sheet!.getRow(4).getCell(7).value).toBe('Nama Pemilik Rekening');
      expect(sheet!.getRow(5).getCell(1).value).toBe('7271010101950001');
      expect(sheet!.getRow(5).getCell(21).value).toBe('Draft');
      expect(sheet!.getRow(5).getCell(22).value).toBe(`'=Potongan seragam`);
      expect(sheet!.getRow(6).getCell(21).value).toBe('Terbit');
      // TOTAL net salary = 4405000 + 3795000 = 8200000 (col 20 after adding Nama Pemilik Rekening)
      expect(sheet!.getRow(7).getCell(1).value).toBe('TOTAL');
      expect(sheet!.getRow(7).getCell(20).value).toBe(8200000);
    } finally {
      captured.cleanup();
    }
  });

  it('exports Daily Attendance Excel & Monthly Matrix Excel cleanly with object position coercion', async () => {
    const captured = captureDispatchedDocuments();
    try {
      const region: Region = {
        id: 'reg-1',
        code: 'PLU',
        name: 'Kantor Palu',
        timezone: 'Asia/Makassar',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      };
      const meta: DailyExportMeta = {
        title: 'Rekap Harian — Yudha Nusantara HRIS',
        regionLabel: 'Kantor Palu',
        periodLabel: '01 Des 2026 s/d 27 Des 2026',
        regionsMap: new Map([[region.id, region]]),
      };

      const attRow = {
        id: 'att-1',
        employee_id: 'emp-1',
        region_id: 'reg-1',
        work_location_id: 'loc-1',
        shift_id: 'shift-1',
        attendance_date: '2026-12-26',
        status: 'late',
        clock_in_at: '2026-12-26T00:20:00Z',
        clock_out_at: '2026-12-26T09:05:00Z',
        late_minutes: 20,
        early_leave_minutes: 0,
        is_outside_radius: false,
        needs_review: true,
        risk_flags: ['BUSINESS_TRIP', 'IMPOSSIBLE_TRAVEL'],
        notes: '=2+2 macet',
        employee: {
          id: 'emp-1',
          employee_code: 'EMP-001',
          full_name: 'Andi Pratama',
          // Intentionally test object-shaped position from backend DTO
          position: { name: 'Driver Lapangan' } as unknown as string,
          region_id: 'reg-1',
        },
        work_location: { id: 'loc-1', name: 'Kantor Palu' },
        shift: { id: 'shift-1', name: 'Shift Pagi', start_time: '08:00', end_time: '17:00', is_overnight: false },
      } as unknown as AttendanceWithRelations;

      await exportDailyAttendanceToExcel([attRow], meta, 'rekap-harian.xlsx');
      const dailyWb = await loadWorkbookFromBlob(captured.docs[0]!.blob);
      const dailySheet = dailyWb.getWorksheet('Log Absensi')!;
      expect(dailySheet.getRow(5).getCell(3).value).toBe('Driver Lapangan');
      expect(dailySheet.getRow(5).getCell(12).value).toBe('WFO');
      expect(dailySheet.getRow(5).getCell(13).value).toBe('Dalam Radius');
      expect(dailySheet.getRow(5).getCell(15).value).toBe(`'=2+2 macet`);
      expect(dailySheet.getRow(5).getCell(16).value).toBe(
        'Perlu Tinjauan (Dinas Luar, Impossible Travel)',
      );

      const matrixRow: MonthlyMatrixRow = {
        employee: attRow.employee as unknown as MonthlyMatrixRow['employee'],
        present: 1,
        late: 1,
        leaveOrPermit: 0,
        alpha: 0,
        outsideRadius: 0,
        attendanceRatePct: 100,
        byDay: { 26: attRow },
      };

      await exportMonthlyMatrixToExcel([matrixRow], 31, meta, 'matriks-bulanan.xlsx');
      const matrixWb = await loadWorkbookFromBlob(captured.docs[1]!.blob);
      expect(matrixWb.getWorksheet('Rekap Bulanan')).toBeDefined();
      expect(matrixWb.getWorksheet('Matriks Harian')).toBeDefined();
      expect(matrixWb.getWorksheet('Matriks Harian')!.getRow(5).getCell(28).value).toBe('T');
    } finally {
      captured.cleanup();
    }
  });

  it('produces valid EMPLOYEE and COMPENSATION import templates with text NIK format', async () => {
    const captured = captureDispatchedDocuments();
    try {
      const empBlob = await createEmployeeImportTemplateBlob();
      const empWb = await loadWorkbookFromBlob(empBlob);
      const empSheet = empWb.getWorksheet('EMPLOYEES')!;
      expect(empSheet).toBeDefined();
      expect(empSheet.getColumn(1).numFmt).toBe('@');
      expect(empSheet.getColumn(5).numFmt).toBe('@');
      expect(empSheet.getRow(2).getCell(5).value).toBe('081234567890');

      await downloadCompensationTemplateXlsx();
      const compWb = await loadWorkbookFromBlob(captured.docs[0]!.blob);
      const compSheet = compWb.getWorksheet('COMPENSATION')!;
      expect(compSheet).toBeDefined();
      expect(compSheet.getColumn(1).numFmt).toBe('@');
      expect(compSheet.getRow(1).getCell(4).value).toBe('Gaji Pokok (IDR)');
    } finally {
      captured.cleanup();
    }
  });

  it('routes all PDF exports through downloadBlob so DownloadNotice works on every device', async () => {
    const captured = captureDispatchedDocuments();
    try {
      const meta: DailyExportMeta = {
        title: 'Laporan Kehadiran — Yudha Nusantara HRIS',
        regionLabel: 'Semua Wilayah',
        periodLabel: '26 Des 2026',
        regionsMap: new Map(),
      };

      exportDailyAttendanceToPdf([], meta, 'daily.pdf');
      exportMonthlyMatrixToPdf([], meta, 'monthly.pdf', 31);
      downloadPayslipPdfV2({
        id: '11111111-1111-4111-8111-111111111111',
        user_id: '22222222-2222-4222-8222-222222222222',
        employee_name: 'Siti Rahma',
        employee_code: 'PLU-010',
        position_name: 'Admin',
        satker_id: '33333333-3333-4333-8333-333333333333',
        satker_name: 'Kantor Palu',
        period_year: 2026,
        period_month: 12,
        period_start_date: '2026-12-01',
        period_end_date: '2026-12-31',
        total_present_days: 22,
        total_late_count: 0,
        total_leave_days: 0,
        total_sick_days: 0,
        total_absent_days: 0,
        base_salary_idr: 4500000,
        allowance_idr: 500000,
        late_deduction_idr: 0,
        absent_deduction_idr: 0,
        bpjs_kesehatan_employee_idr: 45000,
        bpjs_tk_employee_idr: 90000,
        other_deductions_idr: 0,
        net_salary_idr: 4865000,
        is_published: true,
      });

      expect(captured.docs).toHaveLength(3);
      for (const doc of captured.docs) {
        const header = new TextDecoder().decode(new Uint8Array(await doc.blob.slice(0, 5).arrayBuffer()));
        expect(header).toBe('%PDF-');
      }

      // Policy: Inflate emitted PDF streams and verify employee "Diterima oleh" receipt signature is omitted
      const pdfBytes = Buffer.from(await captured.docs[2]!.blob.arrayBuffer());
      const pdfLatin1 = pdfBytes.toString('latin1');
      const inflatedChunks: string[] = [];
      let cursor = 0;
      while (true) {
        const startIdx = pdfLatin1.indexOf('stream\n', cursor);
        if (startIdx === -1) break;
        const endIdx = pdfLatin1.indexOf('\nendstream', startIdx + 7);
        if (endIdx === -1) break;
        try {
          inflatedChunks.push(inflateSync(pdfBytes.subarray(startIdx + 7, endIdx)).toString('latin1'));
        } catch {
          inflatedChunks.push(pdfLatin1.slice(startIdx + 7, endIdx));
        }
        cursor = endIdx + 10;
      }
      const pdfTextStream = inflatedChunks.join('\n');
      expect(pdfTextStream).not.toContain('Diterima oleh');
      expect(pdfTextStream).toContain('Disetujui oleh');
    } finally {
      captured.cleanup();
    }
  });
});
