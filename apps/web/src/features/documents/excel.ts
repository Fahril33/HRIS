import ExcelJS from 'exceljs';
import { downloadBlob } from '@/features/admin-ops/format';

export const XLSX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export type ExcelColumnFormat = 'text' | 'integer' | 'currency' | 'percent';

export interface ExcelColumnSpec {
  header: string;
  width?: number;
  align?: 'left' | 'center' | 'right';
  format?: ExcelColumnFormat;
  wrapText?: boolean;
}

export interface ExcelSheetSpec {
  name: string;
  title?: string;
  subtitle?: string;
  columns: ExcelColumnSpec[];
  rows: ReadonlyArray<ReadonlyArray<unknown>>;
  /** Optional total/summary row appended after data rows (values align 1:1 with columns). */
  totalRow?: ReadonlyArray<unknown>;
  /** Message displayed in a merged row when `rows` is empty. */
  emptyMessage?: string;
  /** Optional legend or footer notes placed below the table. */
  footnotes?: string[];
  /** Enable Excel AutoFilter on the header row (default true when rows > 0). */
  autoFilter?: boolean;
  /** Freeze rows above and including the header row (default true). */
  freezeHeader?: boolean;
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;
const PLACEHOLDER_DASHES = new Set(['-', '—', '–', '--:--']);

/**
 * Coerces arbitrary cell values into safe primitive ExcelJS values:
 * - Preserves finite numbers (so spreadsheets can sum/sort natively).
 * - Prevents `[object Object]` or corrupt ExcelJS XML from nested DTO objects.
 * - Neutralizes CSV/Excel formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).
 */
export function sanitizeExcelCell(value: unknown, format?: ExcelColumnFormat): string | number {
  if (value === null || value === undefined) {
    return format === 'integer' || format === 'currency' || format === 'percent' ? 0 : '';
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 0;
    if (format === 'text') return String(value);
    return value;
  }

  if (typeof value === 'boolean') {
    return value ? 'Ya' : 'Tidak';
  }

  let text: string;
  if (typeof value === 'string') {
    text = value;
  } else if (typeof value === 'object' && 'name' in value && typeof (value as { name?: unknown }).name === 'string') {
    text = (value as { name: string }).name;
  } else {
    text = String(value);
  }

  const trimmed = text.trim();
  if (!trimmed) return '';
  if (PLACEHOLDER_DASHES.has(trimmed)) return trimmed;

  // Neutralize leading formula triggers on non-numeric strings
  if (FORMULA_PREFIX_RE.test(trimmed)) {
    return `'${text}`;
  }

  return text;
}

function formatNumberPattern(format?: ExcelColumnFormat): string | undefined {
  switch (format) {
    case 'text':
      return '@';
    case 'currency':
      return '"Rp" #,##0;-"Rp" #,##0;"Rp" 0';
    case 'integer':
      return '#,##0';
    case 'percent':
      return '0.0"%"';
    default:
      return undefined;
  }
}

function toExcelColLetter(colIndex1Based: number): string {
  let n = colIndex1Based;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters || 'A';
}

/**
 * Sanitizes worksheet names for Excel compatibility (max 31 chars, no []:*?/\).
 */
export function sanitizeSheetName(name: string): string {
  const cleaned = name
    .replace(/[[\]:*?/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'Sheet1').slice(0, 31);
}

export function createStyledWorkbook(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Yudha Nusantara HRIS';
  wb.lastModifiedBy = 'Yudha Nusantara HRIS';
  wb.created = new Date();
  wb.modified = new Date();
  return wb;
}

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
};

export function appendStyledSheet(wb: ExcelJS.Workbook, spec: ExcelSheetSpec): ExcelJS.Worksheet {
  const sheet = wb.addWorksheet(sanitizeSheetName(spec.name));
  const colCount = Math.max(1, spec.columns.length);
  const lastCol = toExcelColLetter(colCount);

  let cursorRow = 1;

  if (spec.title) {
    sheet.mergeCells(`A${cursorRow}:${lastCol}${cursorRow}`);
    const cell = sheet.getCell(`A${cursorRow}`);
    cell.value = sanitizeExcelCell(spec.title);
    cell.font = { name: 'Calibri', bold: true, size: 13, color: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    sheet.getRow(cursorRow).height = 24;
    cursorRow += 1;
  }

  if (spec.subtitle) {
    sheet.mergeCells(`A${cursorRow}:${lastCol}${cursorRow}`);
    const cell = sheet.getCell(`A${cursorRow}`);
    cell.value = sanitizeExcelCell(spec.subtitle);
    cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF475569' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    sheet.getRow(cursorRow).height = 18;
    cursorRow += 1;
  }

  if (spec.title || spec.subtitle) {
    // Blank spacer row before table header
    sheet.getRow(cursorRow).height = 8;
    cursorRow += 1;
  }

  // Header row
  const headerRowIdx = cursorRow;
  const headerRow = sheet.getRow(headerRowIdx);
  headerRow.height = 26;
  spec.columns.forEach((col, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = col.header;
    cell.font = { name: 'Calibri', bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: col.align ?? (col.format === 'currency' || col.format === 'integer' || col.format === 'percent' ? 'right' : 'left'),
      wrapText: true,
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0F172A' } },
      bottom: { style: 'medium', color: { argb: 'FF0022B8' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
  });
  cursorRow += 1;

  // Track max text width per column for clean auto-sizing
  const computedWidths = spec.columns.map((c) => Math.max(c.width ?? 12, c.header.length + 4));

  if (spec.rows.length === 0) {
    sheet.mergeCells(`A${cursorRow}:${lastCol}${cursorRow}`);
    const emptyCell = sheet.getCell(`A${cursorRow}`);
    emptyCell.value = spec.emptyMessage ?? 'Tidak ada data pada filter & periode yang dipilih.';
    emptyCell.font = { name: 'Calibri', italic: true, size: 10, color: { argb: 'FF64748B' } };
    emptyCell.alignment = { vertical: 'middle', horizontal: 'center' };
    emptyCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    emptyCell.border = THIN_BORDER;
    sheet.getRow(cursorRow).height = 24;
    cursorRow += 1;
  } else {
    spec.rows.forEach((rowValues, rowIdx) => {
      const excelRow = sheet.getRow(cursorRow);
      excelRow.height = 20;
      const isAlt = rowIdx % 2 === 1;

      spec.columns.forEach((col, colIdx) => {
        const cell = excelRow.getCell(colIdx + 1);
        const safeVal = sanitizeExcelCell(rowValues[colIdx], col.format);
        cell.value = safeVal;
        cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF1E293B' } };
        if (isAlt) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
        }
        const numFmt = formatNumberPattern(col.format);
        if (numFmt) {
          cell.numFmt = numFmt;
        }
        cell.alignment = {
          vertical: 'middle',
          horizontal:
            col.align ??
            (col.format === 'currency' || col.format === 'integer' || col.format === 'percent'
              ? 'right'
              : 'left'),
          wrapText: Boolean(col.wrapText),
        };
        cell.border = THIN_BORDER;

        const len = String(safeVal).length + (col.format === 'currency' ? 6 : 2);
        if (!col.width && len > computedWidths[colIdx]!) {
          computedWidths[colIdx] = Math.min(44, len);
        }
      });
      cursorRow += 1;
    });
  }

  if (spec.totalRow && spec.totalRow.length > 0) {
    const totalExcelRow = sheet.getRow(cursorRow);
    totalExcelRow.height = 24;
    spec.columns.forEach((col, colIdx) => {
      const cell = totalExcelRow.getCell(colIdx + 1);
      const rawVal = spec.totalRow![colIdx];
      const safeVal =
        rawVal === undefined || rawVal === '' ? '' : sanitizeExcelCell(rawVal, col.format);
      cell.value = safeVal;
      cell.font = { name: 'Calibri', bold: true, size: 10, color: { argb: 'FF0F172A' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEBF0FF' } };
      const numFmt = formatNumberPattern(col.format);
      if (numFmt && safeVal !== '') {
        cell.numFmt = numFmt;
      }
      cell.alignment = {
        vertical: 'middle',
        horizontal:
          col.align ??
          (col.format === 'currency' || col.format === 'integer' || col.format === 'percent'
            ? 'right'
            : 'left'),
      };
      cell.border = {
        top: { style: 'medium', color: { argb: 'FF0022B8' } },
        bottom: { style: 'double', color: { argb: 'FF0F172A' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });
    cursorRow += 1;
  }

  if (spec.footnotes && spec.footnotes.length > 0) {
    cursorRow += 1;
    for (const note of spec.footnotes) {
      sheet.mergeCells(`A${cursorRow}:${lastCol}${cursorRow}`);
      const cell = sheet.getCell(`A${cursorRow}`);
      cell.value = sanitizeExcelCell(note);
      cell.font = { name: 'Calibri', italic: true, size: 9, color: { argb: 'FF64748B' } };
      sheet.getRow(cursorRow).height = 16;
      cursorRow += 1;
    }
  }

  // Apply column widths + text format defaults on column definitions
  spec.columns.forEach((col, idx) => {
    const excelCol = sheet.getColumn(idx + 1);
    excelCol.width = col.width ?? Math.max(10, Math.min(44, computedWidths[idx]!));
    if (col.format === 'text') {
      excelCol.numFmt = '@';
    }
  });

  if (spec.freezeHeader !== false) {
    sheet.views = [{ state: 'frozen', ySplit: headerRowIdx }];
  }

  if (spec.autoFilter !== false && spec.rows.length > 0) {
    sheet.autoFilter = {
      from: { row: headerRowIdx, column: 1 },
      to: { row: headerRowIdx, column: colCount },
    };
  }

  return sheet;
}

/**
 * Serializes an ExcelJS workbook to a validated `.xlsx` Blob (checks ZIP PK header).
 */
export async function exportWorkbookToBlob(wb: ExcelJS.Workbook): Promise<Blob> {
  const buffer = await wb.xlsx.writeBuffer();
  const bytes = new Uint8Array(buffer);
  const isValidZip =
    bytes.byteLength >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04;
  if (!isValidZip) {
    throw new Error('Gagal menghasilkan berkas Excel (.xlsx) yang valid.');
  }
  return new Blob([bytes], { type: XLSX_MIME_TYPE });
}

export async function downloadWorkbook(wb: ExcelJS.Workbook, fileName: string): Promise<Blob> {
  const blob = await exportWorkbookToBlob(wb);
  downloadBlob(blob, fileName);
  return blob;
}
