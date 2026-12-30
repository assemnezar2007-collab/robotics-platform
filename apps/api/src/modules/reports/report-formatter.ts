import type { ReportTableDto } from '@robotics-platform/shared';

const FORMULA_TRIGGER_PATTERN = /^(?:[=+\-@\t\r]|[\s]+[=+\-@])/;

/**
 * Neutralizes CSV/Excel formula injection (OWASP CSV Injection defense)
 * and applies RFC-4180 quoting.
 */
export function formatCsvCell(
  value: string | number | boolean | null | undefined
): string {
  if (value === null || value === undefined) {
    return '';
  }

  let text: string;
  if (typeof value === 'string') {
    text = FORMULA_TRIGGER_PATTERN.test(value) ? `'${value}` : value;
  } else {
    text = String(value);
  }

  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Serializes a ReportTableDto into an RFC-4180 CSV UTF-8 Buffer with
 * formula-injection neutralization applied to every header and cell.
 */
export function generateReportCsv(table: ReportTableDto): Buffer {
  const headerLine = table.columns
    .map((col) => formatCsvCell(col.label))
    .join(',');

  const rowLines = table.rows.map((row) =>
    table.columns.map((col) => formatCsvCell(row[col.key])).join(',')
  );

  const csv = [headerLine, ...rowLines].join('\r\n') + '\r\n';
  return Buffer.from(csv, 'utf8');
}

function escapePdfText(input: string): string {
  return input
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .trim();
}

interface PdfLine {
  text: string;
  bold: boolean;
  size: number;
  y: number;
}

const PAGE_TOP_Y = 760;
const PAGE_BOTTOM_MARGIN_Y = 64;

/**
 * Generates a standards-compliant, zero-dependency multi-page PDF 1.4 tabular report.
 */
export function generateReportPdf(table: ReportTableDto): Buffer {
  const pages: PdfLine[][] = [[]];
  let cursorY = PAGE_TOP_Y;

  const title = `ROBOTICS PLATFORM REPORT - ${table.reportType.toUpperCase()}`;
  const headerSummary = table.columns.map((c) => c.label).join(' | ');

  const startNewPage = () => {
    pages.push([]);
    cursorY = PAGE_TOP_Y;
    const pageNum = pages.length;
    pages[pages.length - 1]!.push({
      text: escapePdfText(`${title} (Page ${pageNum})`),
      bold: true,
      size: 11,
      y: cursorY,
    });
    cursorY -= 20;
    pages[pages.length - 1]!.push({
      text: escapePdfText(headerSummary.slice(0, 96)),
      bold: true,
      size: 8,
      y: cursorY,
    });
    cursorY -= 16;
  };

  const pushLine = (
    text: string,
    opts?: { bold?: boolean; size?: number; gap?: number }
  ) => {
    const gap = opts?.gap ?? 14;
    if (cursorY - gap < PAGE_BOTTOM_MARGIN_Y) {
      startNewPage();
    }
    pages[pages.length - 1]!.push({
      text: escapePdfText(text),
      bold: opts?.bold ?? false,
      size: opts?.size ?? 8,
      y: cursorY,
    });
    cursorY -= gap;
  };

  pushLine(title, { bold: true, size: 13, gap: 22 });
  pushLine(
    `Generated At: ${table.generatedAt.slice(0, 19).replace('T', ' ')} UTC  |  Total Rows: ${table.rows.length}`,
    { size: 9, gap: 18 }
  );

  const summaryEntries = Object.entries(table.summary);
  if (summaryEntries.length > 0) {
    pushLine('SUMMARY:', { bold: true, size: 10, gap: 15 });
    for (const [key, val] of summaryEntries) {
      pushLine(`- ${key}: ${String(val)}`, { size: 9, gap: 14 });
    }
    cursorY -= 6;
  }

  pushLine(headerSummary.slice(0, 96), { bold: true, size: 8, gap: 16 });

  if (table.rows.length === 0) {
    pushLine('No records matched the selected period.', { size: 9, gap: 16 });
  } else {
    table.rows.forEach((row, idx) => {
      const cells = table.columns.map((col) => {
        const raw = row[col.key];
        const str = raw === null || raw === undefined ? '-' : String(raw);
        return str.length > 22 ? `${str.slice(0, 19)}...` : str;
      });
      const line = `${idx + 1}. ${cells.join(' | ')}`;
      pushLine(line.slice(0, 102), { size: 8, gap: 13 });
    });
  }

  const pageObjIds = pages.map((_, idx) => 5 + idx * 2);
  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`,
    '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
  ];

  pages.forEach((pageLines, idx) => {
    const pageObjId = 5 + idx * 2;
    const contentObjId = 6 + idx * 2;
    const streamOps = [
      'BT',
      ...pageLines.map((line) => {
        const font = line.bold ? '/F2' : '/F1';
        return `${font} ${line.size} Tf 1 0 0 1 40 ${line.y} Tm (${line.text}) Tj`;
      }),
      'ET',
    ].join('\n');
    const streamByteLen = Buffer.byteLength(streamOps, 'utf8');

    objects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentObjId} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>\nendobj\n`
    );
    objects.push(
      `${contentObjId} 0 obj\n<< /Length ${streamByteLen} >>\nstream\n${streamOps}\nendstream\nendobj\n`
    );
  });

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'utf8')];
  const offsets: number[] = [0];
  let currentOffset = chunks[0]!.length;

  for (const obj of objects) {
    offsets.push(currentOffset);
    const buf = Buffer.from(obj, 'utf8');
    chunks.push(buf);
    currentOffset += buf.length;
  }

  const xrefOffset = currentOffset;
  const xrefLines = [
    `xref\n0 ${objects.length + 1}\n`,
    '0000000000 65535 f \n',
    ...offsets
      .slice(1)
      .map((off) => `${String(off).padStart(10, '0')} 00000 n \n`),
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  ].join('');

  chunks.push(Buffer.from(xrefLines, 'utf8'));
  return Buffer.concat(chunks);
}
