import ExcelJS from 'exceljs';

export const EXPECTED_COMP_SHEET_NAME = 'COMPENSATION';

export const COMP_IDENTIFIER_HEADERS = ['NIK', 'Kode Karyawan', 'Email'] as const;
export const COMP_REQUIRED_VALUE_HEADERS = ['Gaji Pokok (IDR)'] as const;
export const COMP_REQUIRED_HEADERS = [
  ...COMP_IDENTIFIER_HEADERS,
  ...COMP_REQUIRED_VALUE_HEADERS,
] as const;
export const COMP_OPTIONAL_HEADERS = [
  'Tunjangan Tetap',
  'BPJS Kes Karyawan',
  'BPJS Kes Perusahaan',
  'BPJS TK Karyawan',
  'BPJS TK Perusahaan',
  'Berlaku Sejak (YYYY-MM-DD)',
] as const;

export const ALL_COMP_TEMPLATE_HEADERS = [
  ...COMP_IDENTIFIER_HEADERS,
  ...COMP_REQUIRED_VALUE_HEADERS,
  ...COMP_OPTIONAL_HEADERS,
] as const;

export interface CompensationImportPreviewRow {
  rowNumber: number;
  nik: string;
  employeeCode: string;
  email: string;
  baseSalaryIdr: number | null;
  fixedAllowanceIdr: number;
  bpjsKesEmployeeIdr: number;
  bpjsKesCompanyIdr: number;
  bpjsTkEmployeeIdr: number;
  bpjsTkCompanyIdr: number;
  effectiveFrom: string;
  issues: string[];
  isValid: boolean;
}

export interface CompensationImportPreview {
  sheetName: string;
  hasStandardSheetName: boolean;
  missingRequiredHeaders: string[];
  matchedColumns: string[];
  unknownColumns: string[];
  rows: CompensationImportPreviewRow[];
  totalRows: number;
  validCount: number;
  invalidCount: number;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function cellToText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'object') {
    if ('text' in value && typeof value.text === 'string') return value.text.trim();
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text ?? '').join('').trim();
    }
    if ('result' in value && value.result !== undefined) {
      return cellToText(value.result as ExcelJS.CellValue);
    }
  }
  return '';
}

function normalizeHeaderKey(header: string): string {
  return header.trim().toLowerCase().replace(/\s+/g, ' ');
}

function parseNonNegativeInt(raw: string): { value: number | null; valid: boolean } {
  const cleaned = raw.trim().replace(/[.,\s](?=\d{3}(\D|$))/g, '');
  if (!cleaned) return { value: null, valid: true };
  if (!/^\d+$/.test(cleaned)) {
    return { value: null, valid: false };
  }
  const num = Number(cleaned);
  if (!Number.isSafeInteger(num) || num < 0) {
    return { value: null, valid: false };
  }
  return { value: num, valid: true };
}

export async function parseCompensationImportBuffer(
  buffer: ArrayBuffer,
): Promise<CompensationImportPreview> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  const exactSheet = wb.worksheets.find(
    (ws) => ws.name.trim().toUpperCase() === EXPECTED_COMP_SHEET_NAME,
  );
  const sheet = exactSheet ?? wb.worksheets[0];
  if (!sheet) {
    return {
      sheetName: '',
      hasStandardSheetName: false,
      missingRequiredHeaders: [...COMP_REQUIRED_HEADERS],
      matchedColumns: [],
      unknownColumns: [],
      rows: [],
      totalRows: 0,
      validCount: 0,
      invalidCount: 0,
    };
  }

  const headerRow = sheet.getRow(1);
  const colIndexByKey = new Map<string, number>();
  const matchedColumns: string[] = [];
  const unknownColumns: string[] = [];
  const knownByKey = new Map<string, string>(
    ALL_COMP_TEMPLATE_HEADERS.map((h) => [normalizeHeaderKey(h), h]),
  );

  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const raw = cellToText(cell.value);
    if (!raw) return;
    const key = normalizeHeaderKey(raw);
    if (!colIndexByKey.has(key)) {
      colIndexByKey.set(key, colNumber);
    }
    const canonical = knownByKey.get(key);
    if (canonical) {
      if (!matchedColumns.includes(canonical)) matchedColumns.push(canonical);
    } else {
      unknownColumns.push(raw);
    }
  });

  const missingRequiredHeaders: string[] = COMP_REQUIRED_HEADERS.filter(
    (reqHeader) => !colIndexByKey.has(normalizeHeaderKey(reqHeader)),
  );

  if (missingRequiredHeaders.length > 0) {
    return {
      sheetName: sheet.name,
      hasStandardSheetName: Boolean(exactSheet),
      missingRequiredHeaders,
      matchedColumns,
      unknownColumns,
      rows: [],
      totalRows: 0,
      validCount: 0,
      invalidCount: 0,
    };
  }

  const getVal = (
    row: ExcelJS.Row,
    header: (typeof ALL_COMP_TEMPLATE_HEADERS)[number],
  ): string => {
    const idx = colIndexByKey.get(normalizeHeaderKey(header));
    if (!idx) return '';
    return cellToText(row.getCell(idx).value);
  };

  const rows: CompensationImportPreviewRow[] = [];
  const identifierCounts = new Map<string, number>();

  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const nik = getVal(row, 'NIK').replace(/\s+/g, '');
    const employeeCode = getVal(row, 'Kode Karyawan');
    const email = getVal(row, 'Email').toLowerCase();
    const rawBase = getVal(row, 'Gaji Pokok (IDR)');
    const rawAllowance = getVal(row, 'Tunjangan Tetap');
    const rawKesEmp = getVal(row, 'BPJS Kes Karyawan');
    const rawKesComp = getVal(row, 'BPJS Kes Perusahaan');
    const rawTkEmp = getVal(row, 'BPJS TK Karyawan');
    const rawTkComp = getVal(row, 'BPJS TK Perusahaan');
    const effectiveFrom = getVal(row, 'Berlaku Sejak (YYYY-MM-DD)');

    // Skip blank trailing rows.
    if (
      !nik &&
      !employeeCode &&
      !email &&
      !rawBase &&
      !rawAllowance &&
      !rawKesEmp &&
      !rawKesComp &&
      !rawTkEmp &&
      !rawTkComp &&
      !effectiveFrom
    ) {
      continue;
    }

    const primaryKey = nik
      ? `nik:${nik}`
      : employeeCode
        ? `code:${employeeCode.toLowerCase()}`
        : email
          ? `email:${email}`
          : '';
    if (primaryKey) {
      identifierCounts.set(primaryKey, (identifierCounts.get(primaryKey) ?? 0) + 1);
    }

    const issues: string[] = [];
    if (!nik && !employeeCode && !email) {
      issues.push('Isi minimal satu identitas (NIK, Kode Karyawan, atau Email).');
    }
    if (email && !EMAIL_RE.test(email)) {
      issues.push('Format Email tidak valid.');
    }

    const parsedBase = parseNonNegativeInt(rawBase);
    if (!rawBase) {
      issues.push('Gaji Pokok (IDR) wajib diisi.');
    } else if (!parsedBase.valid || parsedBase.value === null) {
      issues.push('Gaji Pokok (IDR) harus berupa bilangan bulat ≥ 0.');
    }

    const parsedAllowance = parseNonNegativeInt(rawAllowance);
    if (!parsedAllowance.valid) issues.push('Tunjangan Tetap harus bilangan bulat ≥ 0.');

    const parsedKesEmp = parseNonNegativeInt(rawKesEmp);
    if (!parsedKesEmp.valid) issues.push('BPJS Kes Karyawan harus bilangan bulat ≥ 0.');

    const parsedKesComp = parseNonNegativeInt(rawKesComp);
    if (!parsedKesComp.valid) issues.push('BPJS Kes Perusahaan harus bilangan bulat ≥ 0.');

    const parsedTkEmp = parseNonNegativeInt(rawTkEmp);
    if (!parsedTkEmp.valid) issues.push('BPJS TK Karyawan harus bilangan bulat ≥ 0.');

    const parsedTkComp = parseNonNegativeInt(rawTkComp);
    if (!parsedTkComp.valid) issues.push('BPJS TK Perusahaan harus bilangan bulat ≥ 0.');

    if (effectiveFrom && !ISO_DATE_RE.test(effectiveFrom)) {
      issues.push('Berlaku Sejak harus format YYYY-MM-DD.');
    }

    rows.push({
      rowNumber: r,
      nik,
      employeeCode,
      email,
      baseSalaryIdr: parsedBase.value,
      fixedAllowanceIdr: parsedAllowance.value ?? 0,
      bpjsKesEmployeeIdr: parsedKesEmp.value ?? 0,
      bpjsKesCompanyIdr: parsedKesComp.value ?? 0,
      bpjsTkEmployeeIdr: parsedTkEmp.value ?? 0,
      bpjsTkCompanyIdr: parsedTkComp.value ?? 0,
      effectiveFrom,
      issues,
      isValid: issues.length === 0,
    });
  }

  for (const row of rows) {
    const primaryKey = row.nik
      ? `nik:${row.nik}`
      : row.employeeCode
        ? `code:${row.employeeCode.toLowerCase()}`
        : row.email
          ? `email:${row.email}`
          : '';
    if (primaryKey && (identifierCounts.get(primaryKey) ?? 0) > 1) {
      row.issues.push('Identitas karyawan duplikat di dalam file Excel ini.');
    }
    row.isValid = row.issues.length === 0;
  }

  const validCount = rows.filter((r) => r.isValid).length;
  return {
    sheetName: sheet.name,
    hasStandardSheetName: Boolean(exactSheet),
    missingRequiredHeaders,
    matchedColumns,
    unknownColumns,
    rows,
    totalRows: rows.length,
    validCount,
    invalidCount: rows.length - validCount,
  };
}

export async function parseCompensationImportFile(
  file: File,
): Promise<CompensationImportPreview> {
  const buffer = await file.arrayBuffer();
  return parseCompensationImportBuffer(buffer);
}
