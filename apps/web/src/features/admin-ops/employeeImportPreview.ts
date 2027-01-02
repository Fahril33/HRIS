import ExcelJS from 'exceljs';

export const EXPECTED_SHEET_NAME = 'EMPLOYEES';

export const TEMPLATE_REQUIRED_HEADERS = ['Nama Lengkap', 'Email'] as const;
export const TEMPLATE_OPTIONAL_HEADERS = [
  'NIK',
  'Kode Karyawan',
  'Telepon',
  'Role',
  'Satker',
  'Jabatan',
  'Shift',
  'Tanggal Masuk',
  'Nama Bank',
  'Nomor Rekening',
  'Nama Pemilik Rekening',
  'Pemilik Rekening',
  'Atas Nama',
  'Password',
] as const;

export const ALL_TEMPLATE_HEADERS = [
  ...TEMPLATE_REQUIRED_HEADERS,
  ...TEMPLATE_OPTIONAL_HEADERS,
] as const;

export interface ImportPreviewRow {
  rowNumber: number;
  nik: string;
  employeeCode: string;
  fullName: string;
  email: string;
  phone: string;
  role: string;
  satker: string;
  position: string;
  shift: string;
  joinDate: string;
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
  hasPassword: boolean;
  issues: string[];
  isValid: boolean;
}

export interface EmployeeImportPreview {
  sheetName: string;
  hasStandardSheetName: boolean;
  missingRequiredHeaders: string[];
  matchedColumns: string[];
  unknownColumns: string[];
  rows: ImportPreviewRow[];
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

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export async function parseEmployeeImportBuffer(
  buffer: ArrayBuffer,
): Promise<EmployeeImportPreview> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  const exactSheet = wb.worksheets.find(
    (ws) => ws.name.trim().toUpperCase() === EXPECTED_SHEET_NAME,
  );
  const sheet = exactSheet ?? wb.worksheets[0];
  if (!sheet) {
    return {
      sheetName: '',
      hasStandardSheetName: false,
      missingRequiredHeaders: [...TEMPLATE_REQUIRED_HEADERS],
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
    ALL_TEMPLATE_HEADERS.map((h) => [normalizeHeaderKey(h), h]),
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

  const missingRequiredHeaders = TEMPLATE_REQUIRED_HEADERS.filter(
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

  const getVal = (row: ExcelJS.Row, header: (typeof ALL_TEMPLATE_HEADERS)[number]): string => {
    const idx = colIndexByKey.get(normalizeHeaderKey(header));
    if (!idx) return '';
    return cellToText(row.getCell(idx).value);
  };

  const rows: ImportPreviewRow[] = [];
  const emailCounts = new Map<string, number>();
  const nikCounts = new Map<string, number>();

  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const nik = getVal(row, 'NIK').replace(/\s+/g, '');
    const employeeCode = getVal(row, 'Kode Karyawan');
    const fullName = getVal(row, 'Nama Lengkap').replace(/\s+/g, ' ');
    const email = getVal(row, 'Email').toLowerCase();
    const phone = getVal(row, 'Telepon');
    const role = getVal(row, 'Role').toUpperCase();
    const satker = getVal(row, 'Satker');
    const position = getVal(row, 'Jabatan');
    const shift = getVal(row, 'Shift');
    const joinDate = getVal(row, 'Tanggal Masuk');
    const bankName = getVal(row, 'Nama Bank');
    const bankAccountNumberRaw = getVal(row, 'Nomor Rekening').replace(/\s+/g, '');
    const bankAccountName =
      getVal(row, 'Nama Pemilik Rekening') ||
      getVal(row, 'Pemilik Rekening') ||
      getVal(row, 'Atas Nama');
    const password = getVal(row, 'Password');

    // Skip completely blank trailing rows.
    if (
      !nik &&
      !employeeCode &&
      !fullName &&
      !email &&
      !phone &&
      !role &&
      !satker &&
      !position &&
      !shift &&
      !joinDate &&
      !bankName &&
      !bankAccountNumberRaw &&
      !bankAccountName &&
      !password
    ) {
      continue;
    }

    if (email) emailCounts.set(email, (emailCounts.get(email) ?? 0) + 1);
    if (nik) nikCounts.set(nik, (nikCounts.get(nik) ?? 0) + 1);

    const issues: string[] = [];
    if (!fullName || fullName.length < 2) {
      issues.push('Nama Lengkap wajib diisi (min. 2 karakter).');
    }
    if (!email || !EMAIL_RE.test(email)) {
      issues.push('Email wajib diisi dengan format valid.');
    }
    if (nik && (nik.length < 8 || nik.length > 30)) {
      issues.push('NIK harus 8–30 karakter tanpa spasi.');
    }
    if (role && !['EMPLOYEE', 'HRD', 'SUPER_ADMIN'].includes(role)) {
      issues.push(`Role "${role}" tidak dikenal.`);
    }
    if (joinDate && !ISO_DATE_RE.test(joinDate)) {
      issues.push('Tanggal Masuk harus format YYYY-MM-DD.');
    }
    if (bankAccountNumberRaw) {
      if (/[eE][+-]?\d+/.test(bankAccountNumberRaw)) {
        issues.push('Nomor Rekening terbaca notasi ilmiah Excel (format sel sebagai Teks).');
      } else if (!/^\d{6,32}$/.test(bankAccountNumberRaw)) {
        issues.push('Nomor Rekening harus 6–32 digit angka.');
      }
    }
    if (bankName.length > 100) {
      issues.push('Nama Bank maksimal 100 karakter.');
    }
    if (bankAccountName.length > 120) {
      issues.push('Nama Pemilik Rekening maksimal 120 karakter.');
    }
    if (password && (password.length < 8 || utf8ByteLength(password) > 72)) {
      issues.push('Password harus 8 karakter s.d. 72 byte.');
    }

    rows.push({
      rowNumber: r,
      nik,
      employeeCode,
      fullName,
      email,
      phone,
      role: role || 'EMPLOYEE',
      satker,
      position,
      shift,
      joinDate,
      bankName,
      bankAccountNumber: bankAccountNumberRaw,
      bankAccountName,
      hasPassword: Boolean(password),
      issues,
      isValid: issues.length === 0,
    });
  }

  // Flag duplicate emails & NIKs inside the uploaded workbook itself.
  for (const row of rows) {
    if (row.email && (emailCounts.get(row.email) ?? 0) > 1) {
      row.issues.push('Email duplikat di dalam file Excel ini.');
    }
    if (row.nik && (nikCounts.get(row.nik) ?? 0) > 1) {
      row.issues.push('NIK duplikat di dalam file Excel ini.');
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

export async function parseEmployeeImportFile(file: File): Promise<EmployeeImportPreview> {
  const buffer = await file.arrayBuffer();
  return parseEmployeeImportBuffer(buffer);
}
