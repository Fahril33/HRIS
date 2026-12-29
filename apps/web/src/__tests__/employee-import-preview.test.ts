import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { parseEmployeeImportBuffer } from '@/features/admin-ops/employeeImportPreview';

async function buildXlsxBuffer(
  sheetName: string,
  headers: string[],
  rows: Array<Array<string | number | Date>>,
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  ws.addRow(headers);
  for (const row of rows) ws.addRow(row);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

describe('employeeImportPreview — Excel template validation & preview', () => {
  it('validates standard EMPLOYEES template, detects valid rows and flags duplicates/errors', async () => {
    const buffer = await buildXlsxBuffer(
      'EMPLOYEES',
      [
        'NIK',
        'Kode Karyawan',
        'Nama Lengkap',
        'Email',
        'Telepon',
        'Role',
        'Satker',
        'Jabatan',
        'Shift',
        'Tanggal Masuk',
        'Password',
      ],
      [
        ['7271061504950201', 'STG-014', 'Bagas Pratama', 'bagas@sulteng.test', '081245020201', 'EMPLOYEE', 'ST-PALU-01', 'STAF-OPS', 'SULTENG-REG', '2026-01-05', 'SultengQA!2026'],
        ['7271061504950201', 'STG-015', 'Putri Wulandari', 'bagas@sulteng.test', '081245020202', 'EMPLOYEE', 'ST-PALU-01', 'TEK-JAR', 'SULTENG-PAGI', 'bukan-tanggal', 'pendek'],
      ],
    );

    const preview = await parseEmployeeImportBuffer(buffer);
    expect(preview.hasStandardSheetName).toBe(true);
    expect(preview.missingRequiredHeaders).toEqual([]);
    expect(preview.totalRows).toBe(2);
    expect(preview.validCount).toBe(0); // both share duplicate email + NIK
    expect(preview.invalidCount).toBe(2);
    expect(preview.rows[1]!.issues).toEqual(
      expect.arrayContaining([
        'Tanggal Masuk harus format YYYY-MM-DD.',
        'Password harus 8 karakter s.d. 72 byte.',
        'Email duplikat di dalam file Excel ini.',
        'NIK duplikat di dalam file Excel ini.',
      ]),
    );
  });

  it('rejects files missing required headers (Nama Lengkap / Email)', async () => {
    const buffer = await buildXlsxBuffer('Sheet1', ['NIK', 'Telepon'], [['7271061504950201', '0812']]);
    const preview = await parseEmployeeImportBuffer(buffer);
    expect(preview.hasStandardSheetName).toBe(false);
    expect(preview.missingRequiredHeaders).toEqual(['Nama Lengkap', 'Email']);
    expect(preview.totalRows).toBe(0);
  });
});
