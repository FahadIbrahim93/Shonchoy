import type { Invoice, UserBusinessProfile } from '../types';

export interface GeneratedInvoicePdf {
  filename: string;
  mimeType: 'application/pdf';
  bytes: Uint8Array;
  sizeBytes: number;
}

function toPdfAscii(input: string): string {
  const normalized = input
    .replace(/৳/g, 'BDT ')
    .replace(/[—–]/g, '-')
    .replace(/[•·]/g, ' | ')
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return normalized
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function formatPdfMoney(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `BDT ${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word.length > maxChars ? word.slice(0, maxChars) : word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word.length > maxChars ? word.slice(0, maxChars) : word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function pdfText(
  x: number,
  y: number,
  size: number,
  font: 'F1' | 'F2',
  text: string,
  rgb: [number, number, number] = [0.06, 0.09, 0.16]
): string {
  const safeText = toPdfAscii(text);
  if (!safeText) return '';
  return `BT /${font} ${size} Tf ${rgb[0]} ${rgb[1]} ${rgb[2]} rg 1 0 0 1 ${x.toFixed(
    1
  )} ${y.toFixed(1)} Tm (${safeText}) Tj ET\n`;
}

function pdfRightText(
  rightX: number,
  y: number,
  size: number,
  font: 'F1' | 'F2',
  text: string,
  rgb: [number, number, number] = [0.06, 0.09, 0.16]
): string {
  const safeText = toPdfAscii(text);
  if (!safeText) return '';
  // Approximate Helvetica character width ratio (~0.52 * fontSize) for crisp right alignment.
  const estWidth = safeText.length * size * 0.52;
  const x = Math.max(42, rightX - estWidth);
  return `BT /${font} ${size} Tf ${rgb[0]} ${rgb[1]} ${rgb[2]} rg 1 0 0 1 ${x.toFixed(
    1
  )} ${y.toFixed(1)} Tm (${safeText}) Tj ET\n`;
}

function pdfLine(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width = 0.7,
  rgb: [number, number, number] = [0.85, 0.88, 0.92]
): string {
  return `${width} w ${rgb[0]} ${rgb[1]} ${rgb[2]} RG ${x1.toFixed(1)} ${y1.toFixed(
    1
  )} m ${x2.toFixed(1)} ${y2.toFixed(1)} l S\n`;
}

function pdfRectFill(
  x: number,
  y: number,
  w: number,
  h: number,
  rgb: [number, number, number]
): string {
  return `${rgb[0]} ${rgb[1]} ${rgb[2]} rg ${x.toFixed(1)} ${y.toFixed(
    1
  )} ${w.toFixed(1)} ${h.toFixed(1)} re f\n`;
}

export function buildPdfDocumentFromStreams(pageStreams: string[]): Uint8Array {
  const encoder = new TextEncoder();
  const pageCount = Math.max(1, pageStreams.length);

  // Object numbering:
  // 1 = Catalog
  // 2 = Pages
  // 3 = Helvetica (F1)
  // 4 = Helvetica-Bold (F2)
  // For each page i (0..pageCount-1):
  //   pageObjId = 5 + i * 2
  //   contentObjId = 6 + i * 2
  const objects = new Map<number, Uint8Array>();

  const pageRefs: string[] = [];
  for (let i = 0; i < pageCount; i++) {
    const pageObjId = 5 + i * 2;
    const contentObjId = 6 + i * 2;
    pageRefs.push(`${pageObjId} 0 R`);

    const streamBytes = encoder.encode(pageStreams[i]);
    const pageDict =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> ` +
      `/Contents ${contentObjId} 0 R >>`;
    objects.set(pageObjId, encoder.encode(pageDict));

    const header = encoder.encode(`<< /Length ${streamBytes.length} >>\nstream\n`);
    const footer = encoder.encode('\nendstream');
    const fullContent = new Uint8Array(
      header.length + streamBytes.length + footer.length
    );
    fullContent.set(header, 0);
    fullContent.set(streamBytes, header.length);
    fullContent.set(footer, header.length + streamBytes.length);
    objects.set(contentObjId, fullContent);
  }

  objects.set(1, encoder.encode('<< /Type /Catalog /Pages 2 0 R >>'));
  objects.set(
    2,
    encoder.encode(`<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pageCount} >>`)
  );
  objects.set(
    3,
    encoder.encode(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
    )
  );
  objects.set(
    4,
    encoder.encode(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
    )
  );

  const totalObjects = 4 + pageCount * 2;
  const parts: Uint8Array[] = [];
  let cursor = 0;

  const pushBytes = (bytes: Uint8Array) => {
    parts.push(bytes);
    cursor += bytes.length;
  };
  const pushStr = (str: string) => pushBytes(encoder.encode(str));

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const offsets: number[] = new Array(totalObjects + 1).fill(0);
  for (let id = 1; id <= totalObjects; id++) {
    offsets[id] = cursor;
    pushStr(`${id} 0 obj\n`);
    pushBytes(objects.get(id)!);
    pushStr('\nendobj\n');
  }

  const xrefOffset = cursor;
  pushStr(`xref\n0 ${totalObjects + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id <= totalObjects; id++) {
    pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const out = new Uint8Array(cursor);
  let writeAt = 0;
  for (const part of parts) {
    out.set(part, writeAt);
    writeAt += part.length;
  }
  return out;
}

function getAccentRgb(accent?: string): [number, number, number] {
  switch (accent) {
    case 'blue':
      return [0.15, 0.39, 0.92];
    case 'indigo':
      return [0.31, 0.27, 0.9];
    case 'slate':
      return [0.06, 0.09, 0.16];
    case 'amber':
      return [0.85, 0.47, 0.02];
    case 'emerald':
    default:
      return [0.02, 0.59, 0.41];
  }
}

export function sanitizePdfFilename(invoiceNumber: string): string {
  const safeBase = (invoiceNumber || 'invoice')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .slice(0, 64);
  return `${safeBase || 'invoice'}.pdf`;
}

export function createInvoicePdfAttachment(
  invoice: Invoice,
  profile: UserBusinessProfile | null
): GeneratedInvoicePdf {
  const left = 44;
  const right = 551;
  const accentRgb = getAccentRgb(profile?.brandAccent);
  const mutedRgb: [number, number, number] = [0.39, 0.45, 0.55];
  const darkRgb: [number, number, number] = [0.06, 0.09, 0.16];

  const companyName = profile?.businessName?.trim() || 'Shonchoy Store';
  const taxLabel = profile?.taxLabel?.trim() || 'VAT';
  const termsDays = profile?.paymentTermsDays ?? 7;
  const showAddress = profile?.showCustomerAddressOnInvoice !== false;
  const issueDate = new Date(invoice.createdAt);
  const dueDate = new Date(issueDate.getTime() + termsDays * 86_400_000);

  const pages: string[] = [];
  let stream = '';
  let y = 788;

  const drawPageHeader = (isContinuation: boolean) => {
    // Accent bar
    stream += pdfRectFill(left, 804, right - left, 4, accentRgb);
    y = 780;

    stream += pdfText(left, y, 17, 'F2', companyName, accentRgb);
    stream += pdfRightText(
      right,
      y,
      12,
      'F2',
      isContinuation
        ? `INVOICE ${invoice.invoiceNumber} (Cont.)`
        : `INVOICE ${invoice.invoiceNumber}`,
      darkRgb
    );
    y -= 16;

    const contactLine = [
      profile?.businessAddress?.trim(),
      profile?.businessPhone?.trim(),
      profile?.businessEmail?.trim(),
      profile?.binOrTin?.trim() ? `BIN/TIN: ${profile.binOrTin.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    if (contactLine && !isContinuation) {
      for (const wrapped of wrapText(contactLine, 62)) {
        stream += pdfText(left, y, 8.5, 'F1', wrapped, mutedRgb);
        y -= 12;
      }
    }

    stream += pdfRightText(
      right,
      764,
      9,
      'F1',
      `Issued: ${issueDate.toLocaleDateString('en-GB')} | Due: ${dueDate.toLocaleDateString(
        'en-GB'
      )}`,
      mutedRgb
    );
    stream += pdfRightText(
      right,
      751,
      9,
      'F2',
      invoice.paid
        ? `STATUS: PAID (${(invoice.paymentMethod || 'SETTLED').toUpperCase()})`
        : 'STATUS: UNPAID',
      invoice.paid ? [0.02, 0.59, 0.41] : [0.71, 0.33, 0.04]
    );

    y = Math.min(y, 736);
    stream += pdfLine(left, y, right, y, 0.9);
    y -= 18;

    if (!isContinuation) {
      stream += pdfText(left, y, 8.5, 'F2', 'BILL TO', mutedRgb);
      y -= 14;
      stream += pdfText(left, y, 11, 'F2', invoice.customerName, darkRgb);
      y -= 13;
      if (invoice.customerPhone) {
        stream += pdfText(left, y, 9, 'F1', `Phone: ${invoice.customerPhone}`, mutedRgb);
        y -= 12;
      }
      if (showAddress && invoice.customerAddress) {
        for (const addrLine of wrapText(invoice.customerAddress, 74)) {
          stream += pdfText(left, y, 9, 'F1', addrLine, mutedRgb);
          y -= 12;
        }
      }
      y -= 8;
    }

    // Table header
    stream += pdfRectFill(left, y - 5, right - left, 20, [0.96, 0.97, 0.98]);
    stream += pdfText(left + 6, y + 1, 8.5, 'F2', 'ITEM / SKU', mutedRgb);
    stream += pdfRightText(370, y + 1, 8.5, 'F2', 'QTY', mutedRgb);
    stream += pdfRightText(455, y + 1, 8.5, 'F2', 'UNIT PRICE', mutedRgb);
    stream += pdfRightText(right - 6, y + 1, 8.5, 'F2', 'LINE TOTAL', mutedRgb);
    y -= 22;
  };

  drawPageHeader(false);

  for (const item of invoice.items) {
    if (y < 145) {
      pages.push(stream);
      stream = '';
      drawPageHeader(true);
    }

    const titleLines = wrapText(item.name, 46);
    const primaryTitle = titleLines[0] || item.name;
    stream += pdfText(left + 6, y, 9.5, 'F2', primaryTitle, darkRgb);
    stream += pdfRightText(370, y, 9.5, 'F1', String(item.quantity), darkRgb);
    stream += pdfRightText(455, y, 9.5, 'F1', formatPdfMoney(item.price), darkRgb);
    stream += pdfRightText(
      right - 6,
      y,
      9.5,
      'F2',
      formatPdfMoney(item.quantity * item.price),
      darkRgb
    );
    y -= 12;

    if (titleLines.length > 1) {
      stream += pdfText(left + 6, y, 8.5, 'F1', titleLines.slice(1).join(' '), darkRgb);
      y -= 11;
    }
    stream += pdfText(left + 6, y, 8, 'F1', `SKU: ${item.sku}`, mutedRgb);
    y -= 9;
    stream += pdfLine(left, y, right, y, 0.4, [0.92, 0.94, 0.96]);
    y -= 13;
  }

  if (y < 135) {
    pages.push(stream);
    stream = '';
    drawPageHeader(true);
  }

  y -= 6;
  stream += pdfLine(320, y + 8, right, y + 8, 0.8);
  stream += pdfText(330, y - 6, 9.5, 'F1', 'Subtotal', mutedRgb);
  stream += pdfRightText(right - 6, y - 6, 9.5, 'F1', formatPdfMoney(invoice.subtotal), darkRgb);
  y -= 16;

  stream += pdfText(330, y - 6, 9.5, 'F1', `${taxLabel} (${invoice.vatRate}%)`, mutedRgb);
  stream += pdfRightText(right - 6, y - 6, 9.5, 'F1', formatPdfMoney(invoice.vat), darkRgb);
  y -= 18;

  stream += pdfRectFill(320, y - 12, right - 320, 22, [0.95, 0.97, 0.99]);
  stream += pdfText(330, y - 4, 10.5, 'F2', 'TOTAL DUE', darkRgb);
  stream += pdfRightText(
    right - 6,
    y - 4,
    10.5,
    'F2',
    formatPdfMoney(invoice.total),
    accentRgb
  );
  y -= 36;

  const paymentChannels = [
    profile?.bkashNumber?.trim() ? `bKash: ${profile.bkashNumber.trim()}` : '',
    profile?.nagadNumber?.trim() ? `Nagad: ${profile.nagadNumber.trim()}` : '',
    `Terms: Net ${termsDays} days`,
  ]
    .filter(Boolean)
    .join(' | ');

  if (paymentChannels) {
    stream += pdfText(left, y, 8.5, 'F1', paymentChannels, mutedRgb);
    y -= 14;
  }

  const footerNote = profile?.invoiceFooterNote?.trim();
  if (footerNote) {
    for (const noteLine of wrapText(footerNote, 84)) {
      stream += pdfText(left, y, 8.5, 'F1', noteLine, mutedRgb);
      y -= 12;
    }
  }

  pages.push(stream);
  const bytes = buildPdfDocumentFromStreams(pages);
  return {
    filename: sanitizePdfFilename(invoice.invoiceNumber),
    mimeType: 'application/pdf',
    bytes,
    sizeBytes: bytes.byteLength,
  };
}

export function hasNonAsciiInvoiceText(
  invoice: Invoice,
  profile: UserBusinessProfile | null
): boolean {
  const fields = [
    profile?.businessName,
    profile?.businessAddress,
    profile?.invoiceFooterNote,
    invoice.customerName,
    invoice.customerAddress,
    ...invoice.items.map((it) => it.name),
  ];
  return fields.some(
    (val) => typeof val === 'string' && [...val].some((ch) => ch.charCodeAt(0) > 0x7f)
  );
}

export function triggerPdfBytesDownload(
  bytes: Uint8Array,
  filename: string
): void {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const blob = new Blob([buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = sanitizePdfFilename(filename.replace(/\.pdf$/i, ''));
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadInvoicePdf(
  invoice: Invoice,
  profile: UserBusinessProfile | null
): GeneratedInvoicePdf {
  const pdf = createInvoicePdfAttachment(invoice, profile);
  triggerPdfBytesDownload(pdf.bytes, pdf.filename);
  return pdf;
}
