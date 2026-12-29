import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { parseCompensationImportBuffer } from '@/features/payroll/compensationImportPreview';

async function buildWorkbookBuffer(
  sheetName: string,
  headers: string[],
  rows: (string | number)[][],
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  ws.addRow(headers);
  for (const row of rows) {
    ws.addRow(row);
  }
  const out = await wb.xlsx.writeBuffer();
  return out instanceof ArrayBuffer ? out : new Uint8Array(out).buffer;
}

describe('compensationImportPreview', () => {
  it('validates a standard COMPENSATION workbook and flags invalid & duplicate rows', async () => {
    const buffer = await buildWorkbookBuffer(
      'COMPENSATION',
      [
        'NIK',
        'Kode Karyawan',
        'Email',
        'Gaji Pokok (IDR)',
        'Tunjangan Tetap',
        'BPJS Kes Karyawan',
        'BPJS Kes Perusahaan',
        'BPJS TK Karyawan',
        'BPJS TK Perusahaan',
        'Berlaku Sejak (YYYY-MM-DD)',
      ],
      [
        ['7271031108950003', 'STG-EMP-001', 'andi.palu@sulteng.test', 4200000, 750000, 42000, 168000, 84000, 180000, '2026-12-01'],
        ['', 'QA-PEER-01', '', 3500000, 400000, 35000, 140000, 70000, 145000, '2026-12-01'],
        ['7271031108950003', '', '', -100, 0, 0, 0, 0, 0, '01-12-2026'],
      ],
    );

    const parsed = await parseCompensationImportBuffer(buffer);
    expect(parsed.hasStandardSheetName).toBe(true);
    expect(parsed.missingRequiredHeaders).toEqual([]);
    expect(parsed.totalRows).toBe(3);
    expect(parsed.validCount).toBe(1);
    expect(parsed.invalidCount).toBe(2);
    expect(parsed.rows[0]?.issues.some((m) => m.toLowerCase().includes('duplikat'))).toBe(true);
    expect(parsed.rows[1]?.isValid).toBe(true);
    expect(parsed.rows[2]?.issues.some((m) => m.includes('Gaji Pokok'))).toBe(true);
    expect(parsed.rows[2]?.issues.some((m) => m.includes('YYYY-MM-DD'))).toBe(true);
  });

  it('reports missing required headers when template does not match', async () => {
    const buffer = await buildWorkbookBuffer('Sheet1', ['Nama', 'Nominal'], [['Budi', 3000000]]);
    const parsed = await parseCompensationImportBuffer(buffer);
    expect(parsed.hasStandardSheetName).toBe(false);
    expect(parsed.missingRequiredHeaders).toEqual([
      'NIK',
      'Kode Karyawan',
      'Email',
      'Gaji Pokok (IDR)',
    ]);
    expect(parsed.totalRows).toBe(0);
  });
});
