import ExcelJS from 'exceljs';
import {
  EmployeeBulkImportRowSchema,
  type EmployeeBulkImportRow,
} from '@hris/shared';

export interface ParsedBulkImportRow {
  rowNumber: number;
  raw: Record<string, string>;
  data?: EmployeeBulkImportRow;
  errors: string[];
}

export interface BulkImportParseResult {
  rows: ParsedBulkImportRow[];
  validRows: EmployeeBulkImportRow[];
  invalidCount: number;
}

const HEADER_ALIASES: Record<string, keyof EmployeeBulkImportRow> = {
  employee_code: 'employee_code',
  nik: 'employee_code',
  kode_karyawan: 'employee_code',
  full_name: 'full_name',
  nama_lengkap: 'full_name',
  nama: 'full_name',
  email: 'email',
  phone: 'phone',
  telepon: 'phone',
  no_hp: 'phone',
  hp: 'phone',
  region_code: 'region_code',
  kode_wilayah: 'region_code',
  wilayah: 'region_code',
  work_location_name: 'work_location_name',
  lokasi_kerja: 'work_location_name',
  site: 'work_location_name',
  penempatan: 'work_location_name',
  position: 'position',
  jabatan: 'position',
  base_salary: 'base_salary',
  gaji_pokok: 'base_salary',
  annual_leave_quota: 'annual_leave_quota',
  kuota_cuti: 'annual_leave_quota',
  is_flexible_location: 'is_flexible_location',
  lokasi_fleksibel: 'is_flexible_location',
  contract_start: 'contract_start',
  awal_kontrak: 'contract_start',
  contract_end: 'contract_end',
  akhir_kontrak: 'contract_end',
};

function normalizeHeader(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function cellToText(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'object') {
    if ('text' in val && typeof val.text === 'string') return val.text.trim();
    if ('result' in val && val.result !== undefined) return String(val.result).trim();
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((t) => t.text).join('').trim();
    }
  }
  return String(val).trim();
}

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const cleanText = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i]!;
    const next = cleanText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',' || ch === ';') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((c) => c !== '')) rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField.trim());
      if (currentRow.some((c) => c !== '')) rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField.trim());
  if (currentRow.some((c) => c !== '')) rows.push(currentRow);
  return rows;
}

function validateMappedRows(rawRows: Array<{ rowNumber: number; record: Record<string, string> }>): BulkImportParseResult {
  const rows: ParsedBulkImportRow[] = [];
  const validRows: EmployeeBulkImportRow[] = [];
  const seenNik = new Map<string, number>();

  for (const item of rawRows) {
    const candidate: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(item.record)) {
      if (val !== '') {
        candidate[key] = val;
      }
    }

    const parsed = EmployeeBulkImportRowSchema.safeParse(candidate);
    if (!parsed.success) {
      const errors = parsed.error.issues.map((issue) => {
        const field = issue.path.join('.');
        return field ? `${field}: ${issue.message}` : issue.message;
      });
      rows.push({
        rowNumber: item.rowNumber,
        raw: item.record,
        errors,
      });
      continue;
    }

    const dupRow = seenNik.get(parsed.data.employee_code);
    if (dupRow !== undefined) {
      rows.push({
        rowNumber: item.rowNumber,
        raw: item.record,
        errors: [`employee_code: NIK duplikat dengan baris ${dupRow}`],
      });
      continue;
    }

    seenNik.set(parsed.data.employee_code, item.rowNumber);
    validRows.push(parsed.data);
    rows.push({
      rowNumber: item.rowNumber,
      raw: item.record,
      data: parsed.data,
      errors: [],
    });
  }

  return {
    rows,
    validRows,
    invalidCount: rows.length - validRows.length,
  };
}

export async function parseEmployeeImportFile(file: File): Promise<BulkImportParseResult> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.csv')) {
    const text = await file.text();
    const matrix = parseCsvLines(text);
    if (matrix.length < 2) {
      throw new Error('File CSV kosong atau tidak memiliki baris data.');
    }

    const headers = matrix[0]!.map((h) => HEADER_ALIASES[normalizeHeader(h)] ?? normalizeHeader(h));
    const rawRows: Array<{ rowNumber: number; record: Record<string, string> }> = [];
    for (let r = 1; r < matrix.length; r++) {
      const cells = matrix[r]!;
      const record: Record<string, string> = {};
      headers.forEach((key, idx) => {
        if (key) record[key] = (cells[idx] ?? '').trim();
      });
      if (Object.values(record).some((v) => v !== '')) {
        rawRows.push({ rowNumber: r + 1, record });
      }
    }
    return validateMappedRows(rawRows);
  }

  if (lower.endsWith('.xlsx')) {
    const buffer = await file.arrayBuffer();
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);

    const sheet = workbook.worksheets[0];
    if (!sheet || sheet.rowCount < 2) {
      throw new Error('Worksheet Excel kosong atau tidak memiliki baris data.');
    }

    const headerRow = sheet.getRow(1);
    const headers: string[] = [];
    headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const rawName = cellToText(cell.value);
      const normalized = normalizeHeader(rawName);
      headers[colNumber] = HEADER_ALIASES[normalized] ?? normalized;
    });

    const rawRows: Array<{ rowNumber: number; record: Record<string, string> }> = [];
    for (let r = 2; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const record: Record<string, string> = {};
      headers.forEach((key, colNumber) => {
        if (!key) return;
        record[key] = cellToText(row.getCell(colNumber).value);
      });
      if (Object.values(record).some((v) => v !== '')) {
        rawRows.push({ rowNumber: r, record });
      }
    }
    return validateMappedRows(rawRows);
  }

  throw new Error('Format file harus .xlsx atau .csv');
}

export async function createBulkImportTemplateBlob(): Promise<Blob> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Template Karyawan');

  sheet.columns = [
    { header: 'employee_code', key: 'employee_code', width: 18 },
    { header: 'full_name', key: 'full_name', width: 26 },
    { header: 'email', key: 'email', width: 28 },
    { header: 'phone', key: 'phone', width: 18 },
    { header: 'region_code', key: 'region_code', width: 14 },
    { header: 'work_location_name', key: 'work_location_name', width: 28 },
    { header: 'position', key: 'position', width: 20 },
    { header: 'base_salary', key: 'base_salary', width: 16 },
    { header: 'annual_leave_quota', key: 'annual_leave_quota', width: 18 },
    { header: 'is_flexible_location', key: 'is_flexible_location', width: 20 },
    { header: 'contract_start', key: 'contract_start', width: 16 },
    { header: 'contract_end', key: 'contract_end', width: 16 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F172A' },
  };

  sheet.addRow({
    employee_code: '20260101001',
    full_name: 'Contoh Budi Santoso',
    email: 'budi.santoso@contoh.id',
    phone: '081234567890',
    region_code: 'JKT',
    work_location_name: 'Menara Sudirman',
    position: 'Security',
    base_salary: 5100000,
    annual_leave_quota: 12,
    is_flexible_location: 'false',
    contract_start: '2026-01-01',
    contract_end: '2026-12-31',
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
