import autoTableImport, { type UserOptions } from 'jspdf-autotable';
import type { jsPDF } from 'jspdf';

const engine = typeof autoTableImport === 'function'
  ? autoTableImport : (autoTableImport as unknown as { default: typeof autoTableImport }).default;

// Characters natively supported by jsPDF's built-in WinAnsiEncoding (Helvetica).
const WINANSI_EXTRA_CODEPOINTS = new Set([
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6,
  0x2030, 0x0160, 0x2039, 0x0152, 0x017d, 0x2018, 0x2019, 0x201c,
  0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a,
  0x0153, 0x017e, 0x0178,
]);

function needsUnicodeCanvas(line: string): boolean {
  for (const ch of line) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp >= 0x20 && cp <= 0xff) continue;
    if (WINANSI_EXTRA_CODEPOINTS.has(cp)) continue;
    return true;
  }
  return false;
}

// Draw characters absent from the PDF's built-in WinAnsi font with the device's Unicode
// fonts. The original cell text still determines wrapping and page breaks.
export function documentTable(doc: jsPDF, options: UserOptions) {
  const unicode = new WeakMap<object, string[]>();
  engine(doc, {
    ...options,
    willDrawCell(data) {
      const result = options.willDrawCell?.(data);
      if (result === false) return false;
      if (data.cell.text.some(needsUnicodeCanvas)) {
        unicode.set(data.cell, data.cell.text);
        data.cell.text = [];
      }
      return result;
    },
    didDrawCell(data) {
      const lines = unicode.get(data.cell);
      if (lines) {
        data.cell.text = lines;
        const fontSize = data.cell.styles.fontSize;
        const scale = doc.internal.scaleFactor;
        const width = Math.max(1, data.cell.width - data.cell.padding('horizontal'));
        const height = Math.max(1, data.cell.height - data.cell.padding('vertical'));
        const canvas = document.createElement('canvas');
        // 2x scale keeps text crisp while using 4x less RAM than 4x on mobile Safari/low-end devices.
        const pixels = 2;
        canvas.width = Math.ceil(width * pixels);
        canvas.height = Math.ceil(height * pixels);
        const context = canvas.getContext('2d');
        if (!context) {
          canvas.width = 0;
          canvas.height = 0;
          throw new Error('Teks dokumen gagal dirender.');
        }
        try {
          context.font = `${data.cell.styles.fontStyle.includes('bold') ? 'bold ' : ''}${fontSize / scale * pixels}px Arial, sans-serif`;
          context.textBaseline = 'top';
          const color = data.cell.styles.textColor;
          context.fillStyle = Array.isArray(color) ? `rgb(${color.join(',')})` : typeof color === 'number' ? `rgb(${color},${color},${color})` : typeof color === 'string' ? color : '#000';
          const lineHeight = fontSize / scale * doc.getLineHeightFactor();
          const align = data.cell.styles.halign;
          context.textAlign = align === 'center' || align === 'right' ? align : 'left';
          const x = align === 'center' ? canvas.width / 2 : align === 'right' ? canvas.width : 0;
          const contentHeight = lines.length * lineHeight;
          const valign = data.cell.styles.valign;
          const y = valign === 'middle' ? Math.max(0, (height - contentHeight) / 2)
            : valign === 'bottom' ? Math.max(0, height - contentHeight) : 0;
          lines.forEach((line, index) => context.fillText(line, x, (y + index * lineHeight) * pixels, canvas.width));
          doc.addImage(canvas.toDataURL('image/png'), 'PNG',
            data.cell.x + data.cell.padding('left'), data.cell.y + data.cell.padding('top'), width, height);
        } finally {
          // Immediately release canvas backing buffer (critical for iOS Safari memory limits).
          canvas.width = 0;
          canvas.height = 0;
        }
      }
      options.didDrawCell?.(data);
    },
  });
}
