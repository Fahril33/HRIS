import './test-shims';
import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, unlinkSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { PHOTO_MAX_BYTES } from '@hris/shared';

function consumeGeneratedPdf(fileName: string): string {
  const buf = readFileSync(fileName);
  unlinkSync(fileName);
  return buf.subarray(0, 5).toString('utf8');
}
import { parseEmployeeImportFile } from '@/features/admin-ops/bulkImportParser';
import {
  exportDailyAttendanceToExcel,
  exportDailyAttendanceToPdf,
  exportMonthlyMatrixToExcel,
  exportMonthlyMatrixToPdf,
} from '@/features/admin-ops/exporters';
import {
  computeFinalDeduction,
  computeTakeHomePay,
  exportDeductionsToPdf,
  exportDeductionsToXlsx,
} from '@/features/admin-hr/deductionExporters';
import { downloadEmployeePayslipPdf } from '@/features/mobile/payslipPdf';
import { captureAndStampSelfie } from '@/features/mobile/selfieCapture';
import { recordedDownloads, recordedWatermarks, resetTestShims } from './test-shims';

const REGION_ID = 'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const EMP_ID = '33333333-3333-4333-8333-333333333333';

describe('Frontend Feature Engines (Bulk Import, Excel/PDF Export, Selfie Watermark)', () => {
  beforeEach(() => {
    resetTestShims();
  });

  it('parseEmployeeImportFile parses CSV & XLSX with Indonesian headers and flags duplicates/errors', async () => {
    const csvContent = [
      'NIK,Nama Lengkap,Kode Wilayah,Lokasi Kerja,Gaji Pokok,Awal Kontrak,Akhir Kontrak',
      'JKT001,Budi Santoso,jkt,Menara Sudirman,5200000,2026-01-01,2027-01-01',
      'JKT001,Duplikat NIK,JKT,Menara Sudirman,5000000,2026-01-01,2027-01-01',
      'X,Nama Pendek NIK,JKT,,5000000,2026-05-01,2026-01-01',
    ].join('\n');

    const csvFile = {
      name: 'karyawan.csv',
      text: async () => csvContent,
    } as unknown as File;

    const csvResult = await parseEmployeeImportFile(csvFile);
    assert.equal(csvResult.validRows.length, 1);
    assert.equal(csvResult.invalidCount, 2);
    assert.equal(csvResult.validRows[0]?.employee_code, 'JKT001');
    assert.equal(csvResult.validRows[0]?.region_code, 'JKT');

    // Real XLSX workbook parse
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    ws.addRow(['employee_code', 'full_name', 'region_code', 'base_salary']);
    ws.addRow(['JTM001', 'Rina Wijaya', 'jtm', 4850000]);
    const xlsxBuf = await wb.xlsx.writeBuffer();

    const xlsxFile = {
      name: 'karyawan.xlsx',
      arrayBuffer: async () => xlsxBuf,
    } as unknown as File;

    const xlsxResult = await parseEmployeeImportFile(xlsxFile);
    assert.equal(xlsxResult.validRows.length, 1);
    assert.equal(xlsxResult.invalidCount, 0);
    assert.equal(xlsxResult.validRows[0]?.region_code, 'JTM');
  });

  it('Attendance & Monthly Matrix Excel (.xlsx) and PDF (.pdf) exporters produce valid files', async () => {
    const regionsMap = new Map([
      [
        REGION_ID,
        {
          id: REGION_ID,
          code: 'JKT',
          name: 'DKI Jakarta',
          timezone: 'Asia/Jakarta' as const,
          work_days: [1, 2, 3, 4, 5, 6],
          is_active: true,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
      ],
    ]);

    const attRow = {
      id: 'att-1',
      employee_id: EMP_ID,
      region_id: REGION_ID,
      work_location_id: 'loc-1',
      shift_id: 'sh-1',
      attendance_date: '2026-11-30',
      clock_in_at: '2026-11-30T01:05:00.000Z',
      clock_in_lat: -6.208763,
      clock_in_lng: 106.845599,
      clock_in_accuracy_m: 12,
      clock_in_distance_m: 15,
      clock_in_photo_path: `${EMP_ID}/2026-11-30/in.webp`,
      clock_out_at: '2026-11-30T10:02:00.000Z',
      clock_out_lat: -6.208763,
      clock_out_lng: 106.845599,
      clock_out_accuracy_m: 12,
      clock_out_distance_m: 15,
      clock_out_photo_path: `${EMP_ID}/2026-11-30/out.webp`,
      late_minutes: 0,
      early_leave_minutes: 0,
      status: 'present' as const,
      is_outside_radius: false,
      notes: null,
      ess_request_id: null,
      corrected_by: null,
      corrected_at: null,
      created_at: '2026-11-30T01:05:00.000Z',
      updated_at: '2026-11-30T10:02:00.000Z',
      employee: { id: EMP_ID, employee_code: 'JKT001', full_name: 'Budi Santoso', position: 'Security' },
      work_location: { id: 'loc-1', name: 'Menara Sudirman' },
      shift: { id: 'sh-1', name: 'Shift Pagi', start_time: '08:00', end_time: '17:00', is_overnight: false },
    };

    const meta = {
      title: 'Rekap Absensi Harian',
      regionLabel: 'DKI Jakarta',
      periodLabel: '30 Nov 2026',
      regionsMap,
    };

    await exportDailyAttendanceToExcel([attRow], meta, 'rekap.xlsx');
    exportDailyAttendanceToPdf([attRow], meta, 'rekap.pdf');

    const matrixRow = {
      employee: {
        id: EMP_ID,
        employee_code: 'JKT001',
        full_name: 'Budi Santoso',
        email: null,
        auth_email: 'jkt001@karyawan.hris.local',
        phone: null,
        role: 'employee' as const,
        region_id: REGION_ID,
        work_location_id: 'loc-1',
        position: 'Security',
        base_salary: 5400000,
        annual_leave_quota: 12,
        is_flexible_location: false,
        contract_start: '2026-01-01',
        contract_end: '2027-01-01',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        region: regionsMap.get(REGION_ID)!,
        work_location: { id: 'loc-1', name: 'Menara Sudirman' },
      },
      present: 20,
      late: 1,
      leaveOrPermit: 0,
      alpha: 0,
      outsideRadius: 0,
      attendanceRatePct: 95.5,
      byDay: { 30: attRow },
    };

    await exportMonthlyMatrixToExcel([matrixRow], 30, meta, 'matriks.xlsx');
    exportMonthlyMatrixToPdf([matrixRow], meta, 'matriks.pdf');

    assert.equal(recordedDownloads.length, 2);

    // Re-read generated XLSX buffer with ExcelJS to confirm workbook integrity
    const xlsxRec = recordedDownloads.find((d) => d.fileName === 'rekap.xlsx')!;
    const loadedWb = new ExcelJS.Workbook();
    await loadedWb.xlsx.load(await xlsxRec.blob.arrayBuffer());
    const sheet = loadedWb.getWorksheet('Log Absensi');
    assert.ok(sheet && sheet.rowCount >= 5);

    assert.equal(consumeGeneratedPdf('rekap.pdf'), '%PDF-');
    assert.equal(consumeGeneratedPdf('matriks.pdf'), '%PDF-');
  });

  it('Deduction & Payslip calculation and Excel/PDF exports work cleanly', async () => {
    const deductionRow = {
      id: 'md-1',
      employee_id: EMP_ID,
      region_id: REGION_ID,
      period_month: 11,
      period_year: 2026,
      working_days_basis: 26,
      total_alpha: 1,
      total_late_minutes: 25,
      total_early_leave_minutes: 0,
      total_no_clock_out: 0,
      total_unpaid_leave: 0,
      total_deduction_amount: 225000,
      breakdown_json: {
        daily_rate: 200000,
        generated_at: '2026-11-30T00:00:00Z',
        items: [
          {
            category: 'alpha' as const,
            rule_id: null,
            rule_name: 'Potongan Alpha',
            calc_type: 'percentage_daily' as const,
            occurrences: 1,
            minutes: 0,
            amount: 200000,
          },
          {
            category: 'late' as const,
            rule_id: null,
            rule_name: 'Telat Tier 1',
            calc_type: 'fixed_amount' as const,
            occurrences: 1,
            minutes: 25,
            amount: 25000,
          },
        ],
      },
      manual_adjustment: -25000,
      adjustment_note: 'Koreksi gangguan GPS',
      status: 'finalized' as const,
      finalized_by: 'sa-1',
      finalized_at: '2026-11-30T08:00:00Z',
      created_at: '2026-11-30T00:00:00Z',
      updated_at: '2026-11-30T08:00:00Z',
      employee: {
        id: EMP_ID,
        employee_code: 'JKT001',
        full_name: 'Budi Santoso',
        position: 'Security',
        base_salary: 5200000,
      },
      region: { id: REGION_ID, code: 'JKT', name: 'DKI Jakarta' },
    };

    assert.equal(computeFinalDeduction(deductionRow), 200000);
    const takeHome = computeTakeHomePay(deductionRow);
    assert.equal(takeHome.estimatedTakeHome, 5000000);

    await exportDeductionsToXlsx([deductionRow], {
      periodMonth: 11,
      periodYear: 2026,
      regionName: 'DKI Jakarta',
    });
    exportDeductionsToPdf([deductionRow], {
      periodMonth: 11,
      periodYear: 2026,
      regionName: 'DKI Jakarta',
    });

    downloadEmployeePayslipPdf({
      profile: {
        id: EMP_ID,
        employee_code: 'JKT001',
        full_name: 'Budi Santoso',
        email: null,
        phone: '081234567890',
        role: 'employee',
        region_id: REGION_ID,
        work_location_id: 'loc-1',
        position: 'Security',
        base_salary: 5200000,
        annual_leave_quota: 12,
        is_flexible_location: false,
        contract_start: '2026-01-01',
        contract_end: '2027-01-01',
        is_active: true,
        region: { id: REGION_ID, code: 'JKT', name: 'DKI Jakarta', timezone: 'Asia/Jakarta' },
        work_location: { id: 'loc-1', name: 'Menara Sudirman', address: null, latitude: -6.2, longitude: 106.8, radius_meters: 150 },
      },
      month: 11,
      year: 2026,
      deduction: deductionRow,
      approvedOvertimeHours: 3,
    });

    assert.equal(recordedDownloads.length, 1);
    const xlsx = recordedDownloads[0]!;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await xlsx.blob.arrayBuffer());
    assert.ok(wb.getWorksheet('Rekap Potongan'));

    assert.equal(consumeGeneratedPdf('rekap-potongan-2026-11-dki-jakarta.pdf'), '%PDF-');
    assert.equal(consumeGeneratedPdf('Slip-Gaji-JKT001-2026-11.pdf'), '%PDF-');
  });

  it('captureAndStampSelfie stamps watermark metadata and compresses below 120 KB', async () => {
    const fakeVideo = { videoWidth: 1280, videoHeight: 960 } as HTMLVideoElement;

    const captured = await captureAndStampSelfie(fakeVideo, {
      dateTimeLabel: '30 Nov 2026, 08:05:10 WIB',
      employeeName: 'Budi Santoso',
      employeeCode: 'JKT001',
      siteName: 'Menara Sudirman',
      lat: -6.208763,
      lng: 106.845599,
      accuracyM: 12.4,
    });

    assert.ok(captured.sizeBytes <= PHOTO_MAX_BYTES, `size ${captured.sizeBytes} exceeded 120KB`);
    assert.match(captured.dataUrl, /^data:image\/(webp|jpeg);base64,/);

    const watermark = recordedWatermarks[0]!;
    const joined = watermark.texts.join(' ');
    assert.match(joined, /Budi Santoso/);
    assert.match(joined, /JKT001/);
    assert.match(joined, /Menara Sudirman/);
    assert.match(joined, /-6\.208763, 106\.845599/);
    assert.ok(watermark.attempts.length >= 2, 'should retry at lower quality when first attempt > 120KB');
  });
});
