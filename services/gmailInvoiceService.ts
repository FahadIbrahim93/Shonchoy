import { formatBDT } from '../i18n';
import type { Invoice, UserBusinessProfile } from '../types';
import { assertWorkspaceTokenPresent } from './googleWorkspaceAuth';
import { createInvoicePdfAttachment, sanitizePdfFilename } from './invoicePdf';
import {
  base64UrlEncodeUtf8,
  bytesToBase64,
  sanitizeEmailHeader,
  workspaceFetch,
} from './workspaceApi';

export interface InvoiceEmailDraft {
  subject: string;
  body: string;
  suggestedFilename: string;
}

export interface SendInvoicePdfResult {
  id: string;
  threadId?: string;
  attachmentFilename?: string;
  attachmentBytes?: number;
}

function wrapBase64(b64: string, lineLength = 76): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += lineLength) {
    lines.push(b64.slice(i, i + lineLength));
  }
  return lines.join('\r\n');
}

function encodeRfc2047Subject(subject: string): string {
  const bytes = new TextEncoder().encode(subject);
  return `=?UTF-8?B?${bytesToBase64(bytes)}?=`;
}

export function buildInvoiceEmailDraft(
  invoice: Invoice,
  profile: UserBusinessProfile | null
): InvoiceEmailDraft {
  const company = profile?.businessName?.trim() || 'Shonchoy Store';
  const taxLabel = profile?.taxLabel?.trim() || 'VAT';
  const terms = profile?.paymentTermsDays ?? 7;
  const dueDate = new Date(
    new Date(invoice.createdAt).getTime() + terms * 86_400_000
  ).toLocaleDateString('en-GB');

  const walletLines = [
    profile?.bkashNumber?.trim() ? `bKash: ${profile.bkashNumber.trim()}` : '',
    profile?.nagadNumber?.trim() ? `Nagad: ${profile.nagadNumber.trim()}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const subject = `${company}: Invoice ${invoice.invoiceNumber} (${
    invoice.paid ? 'Payment Receipt' : 'Payment Reminder'
  })`;

  const body = [
    `Hello ${invoice.customerName},`,
    '',
    invoice.paid
      ? `Thank you for settling invoice ${invoice.invoiceNumber} for ${formatBDT(
          invoice.total
        )}. Please find the attached PDF copy for your records.`
      : `Please find the attached PDF invoice ${invoice.invoiceNumber} totaling ${formatBDT(
          invoice.total
        )} (due ${dueDate}).`,
    '',
    'Items:',
    ...invoice.items.map(
      (l) => `- ${l.name} x${l.quantity}: ${formatBDT(l.quantity * l.price)}`
    ),
    '',
    `${taxLabel} (${invoice.vatRate}%): ${formatBDT(invoice.vat)}`,
    `Total: ${formatBDT(invoice.total)}`,
    walletLines ? `\nPayment channels: ${walletLines}` : '',
    '',
    profile?.invoiceFooterNote?.trim() || `Regards,\n${company}`,
  ]
    .filter((line) => line !== undefined)
    .join('\n');

  return {
    subject,
    body,
    suggestedFilename: sanitizePdfFilename(invoice.invoiceNumber),
  };
}

export function buildMimeMessageWithPdf(params: {
  to: string;
  subject: string;
  body: string;
  attachment?: {
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
  };
}): string {
  const cleanTo = sanitizeEmailHeader(params.to);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)) {
    throw new Error('Enter a valid recipient email address.');
  }

  const cleanSubject = sanitizeEmailHeader(params.subject) || 'Invoice';
  const cleanBody = params.body.trim();
  if (!cleanBody) {
    throw new Error('Email message body cannot be empty.');
  }

  const encodedSubject = encodeRfc2047Subject(cleanSubject);
  const textPartBase64 = wrapBase64(
    bytesToBase64(new TextEncoder().encode(cleanBody))
  );

  if (!params.attachment) {
    return [
      `To: ${cleanTo}`,
      `Subject: ${encodedSubject}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      textPartBase64,
    ].join('\r\n');
  }

  const safeFilename = sanitizeEmailHeader(params.attachment.filename).replace(
    /["\\;]/g,
    '_'
  );
  const boundary = `shonchoy_pdf_${crypto.randomUUID().replace(/-/g, '')}`;
  const pdfBase64 = wrapBase64(bytesToBase64(params.attachment.bytes));

  return [
    `To: ${cleanTo}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    textPartBase64,
    '',
    `--${boundary}`,
    `Content-Type: ${params.attachment.mimeType}; name="${safeFilename}"`,
    `Content-Disposition: attachment; filename="${safeFilename}"`,
    'Content-Transfer-Encoding: base64',
    '',
    pdfBase64,
    '',
    `--${boundary}--`,
  ].join('\r\n');
}

export async function sendInvoicePdfViaGmail(
  token: string,
  params: {
    to: string;
    subject: string;
    body: string;
    invoice?: Invoice | null;
    profile?: UserBusinessProfile | null;
    attachPdf?: boolean;
  }
): Promise<SendInvoicePdfResult> {
  const safeToken = assertWorkspaceTokenPresent(token, 'Gmail');
  const shouldAttachPdf = Boolean(params.attachPdf && params.invoice);
  const pdf =
    shouldAttachPdf && params.invoice
      ? createInvoicePdfAttachment(params.invoice, params.profile || null)
      : undefined;

  const rawMime = buildMimeMessageWithPdf({
    to: params.to,
    subject: params.subject,
    body: params.body,
    attachment: pdf
      ? {
          filename: pdf.filename,
          mimeType: pdf.mimeType,
          bytes: pdf.bytes,
        }
      : undefined,
  });

  const sent = await workspaceFetch<{ id: string; threadId?: string }>(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    safeToken,
    {
      method: 'POST',
      body: JSON.stringify({ raw: base64UrlEncodeUtf8(rawMime) }),
    }
  );

  return {
    id: sent.id,
    threadId: sent.threadId,
    attachmentFilename: pdf?.filename,
    attachmentBytes: pdf?.sizeBytes,
  };
}
