import type { OrderDto } from '@robotics-platform/shared';

function escapePdfText(input: string): string {
  // Normalize to printable ASCII for standard Type1 Helvetica font safety
  const ascii = input
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
  return ascii.trim();
}

function formatPiastersEgp(piasters: number): string {
  return `EGP ${(piasters / 100).toFixed(2)}`;
}

export interface InvoiceCustomerInfo {
  fullName: string;
  email: string;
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
 * Generates a standards-compliant, zero-dependency multi-page PDF 1.4 invoice buffer
 * for an order (amounts in EGP, immutable order snapshots, payment/refund status).
 * Automatically paginates across multiple pages so large electronics BOM orders
 * never drop line items.
 */
export function generateOrderInvoicePdf(
  order: OrderDto,
  customer: InvoiceCustomerInfo | null
): Buffer {
  const pages: PdfLine[][] = [[]];
  let cursorY = PAGE_TOP_Y;

  const startNewPage = () => {
    pages.push([]);
    cursorY = PAGE_TOP_Y;
    const pageNum = pages.length;
    pages[pages.length - 1]!.push({
      text: escapePdfText(
        `ROBOTICS & ELECTRONICS PLATFORM - INVOICE ${order.orderNumber} (Page ${pageNum})`
      ),
      bold: true,
      size: 11,
      y: cursorY,
    });
    cursorY -= 24;
  };

  const pushLine = (
    text: string,
    opts?: { bold?: boolean; size?: number; gap?: number }
  ) => {
    const gap = opts?.gap ?? 16;
    if (cursorY - gap < PAGE_BOTTOM_MARGIN_Y) {
      startNewPage();
    }
    pages[pages.length - 1]!.push({
      text: escapePdfText(text),
      bold: opts?.bold ?? false,
      size: opts?.size ?? 10,
      y: cursorY,
    });
    cursorY -= gap;
  };

  pushLine('ROBOTICS & ELECTRONICS PLATFORM - TAX / ORDER INVOICE', {
    bold: true,
    size: 14,
    gap: 24,
  });
  pushLine(`Order Number: ${order.orderNumber}`, { bold: true, size: 11 });
  pushLine(
    `Issued At: ${new Date(order.createdAt).toISOString().slice(0, 19).replace('T', ' ')} UTC`
  );
  pushLine(
    `Payment Method: ${order.paymentMethod.toUpperCase()}  |  Payment Status: ${order.paymentStatus.toUpperCase()}`
  );
  pushLine(
    `Fulfillment Status: ${order.fulfillmentStatus.toUpperCase()}${
      order.shippingMethod?.trackingNumber
        ? `  |  Tracking: ${order.shippingMethod.trackingNumber}`
        : ''
    }`,
    { gap: 22 }
  );

  if (customer) {
    pushLine('BILL TO:', { bold: true });
    pushLine(`${customer.fullName || 'Customer'} <${customer.email}>`);
  }
  if (order.shippingAddress) {
    pushLine(
      `Ship To: ${order.shippingAddress.recipientName}, ${order.shippingAddress.line1}, ${order.shippingAddress.city}, ${order.shippingAddress.country} (${order.shippingAddress.phone})`,
      { gap: 22 }
    );
  } else {
    cursorY -= 8;
  }

  pushLine(`ORDER ITEMS (${order.items.length}):`, {
    bold: true,
    size: 11,
    gap: 18,
  });
  for (const item of order.items) {
    const skuTag = item.sku ? ` [${item.sku}]` : '';
    const titleShort = item.title.slice(0, 48);
    pushLine(
      `- ${titleShort}${skuTag}  x${item.quantity}  @ ${formatPiastersEgp(item.unitPrice)}  = ${formatPiastersEgp(item.lineTotal)}`
    );
  }

  cursorY -= 10;
  // Keep summary block together when near bottom of page
  if (cursorY < 160) {
    startNewPage();
  }
  pushLine('SUMMARY (EGP):', { bold: true, size: 11, gap: 18 });
  pushLine(`Subtotal: ${formatPiastersEgp(order.pricing.subtotal)}`);
  if (order.pricing.discountTotal > 0) {
    const codeTag = order.couponSnapshot
      ? ` (${order.couponSnapshot.code})`
      : '';
    pushLine(
      `Discount${codeTag}: -${formatPiastersEgp(order.pricing.discountTotal)}`
    );
  }
  pushLine(`Shipping: ${formatPiastersEgp(order.pricing.shippingTotal)}`);
  if (order.pricing.taxTotal > 0) {
    pushLine(`Tax: ${formatPiastersEgp(order.pricing.taxTotal)}`);
  }
  pushLine(`GRAND TOTAL: ${formatPiastersEgp(order.pricing.grandTotal)}`, {
    bold: true,
    size: 12,
    gap: 20,
  });

  if (order.refundedTotal > 0) {
    pushLine(
      `REFUNDED TOTAL: -${formatPiastersEgp(order.refundedTotal)}  |  NET PAID: ${formatPiastersEgp(
        Math.max(0, order.pricing.grandTotal - order.refundedTotal)
      )}`,
      { bold: true, size: 10, gap: 18 }
    );
  }

  // Object numbering:
  // 1 = Catalog, 2 = Pages, 3 = Font F1 (Helvetica), 4 = Font F2 (Helvetica-Bold)
  // For each page i (0-based): pageObjId = 5 + i*2, contentObjId = 6 + i*2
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
        return `${font} ${line.size} Tf 1 0 0 1 48 ${line.y} Tm (${line.text}) Tj`;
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
