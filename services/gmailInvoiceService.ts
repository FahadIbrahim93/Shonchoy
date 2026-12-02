import { formatBDT } from '../i18n';
import type { Invoice, Locale, UserBusinessProfile } from '../types';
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

export interface BulkReminderTarget {
  invoice: Invoice;
  to: string;
}

export interface BulkReminderSendResult {
  sent: Array<{ invoiceNumber: string; to: string; messageId: string }>;
  failed: Array<{ invoiceNumber: string; to: string; error: string }>;
}

const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

function resolveValidReplyTo(
  explicitReplyTo: string | undefined,
  profile: UserBusinessProfile | null | undefined
): string | undefined {
  const candidate = sanitizeEmailHeader(
    explicitReplyTo || profile?.businessEmail || ''
  );
  if (candidate && SIMPLE_EMAIL_REGEX.test(candidate)) {
    return candidate;
  }
  return undefined;
}

export function buildInvoiceEmailDraft(
  invoice: Invoice,
  profile: UserBusinessProfile | null,
  locale: Locale = 'en'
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

  if (locale === 'bn') {
    const subject = `${company}: ইনভয়েস ${invoice.invoiceNumber} (${
      invoice.paid ? 'পেমেন্ট রসিদ' : 'বকেয়া রিমাইন্ডার'
    })`;

    const body = [
      `প্রিয় ${invoice.customerName},`,
      '',
      invoice.paid
        ? `${invoice.invoiceNumber} নম্বর ইনভয়েসের ${formatBDT(
            invoice.total
          )} পরিশোধ করার জন্য ধন্যবাদ। সংযুক্ত PDF কপিটি আপনার রেকর্ডের জন্য সংরক্ষণ করুন।`
        : `${invoice.invoiceNumber} নম্বর ইনভয়েস (মোট ${formatBDT(
            invoice.total
          )}, পরিশোধের শেষ তারিখ ${dueDate}) অনুগ্রহ করে দেখুন এবং সংযুক্ত PDF ইনভয়েসটি সংরক্ষণ করুন।`,
      '',
      'পণ্য তালিকা:',
      ...invoice.items.map(
        (l) => `- ${l.name} x${l.quantity}: ${formatBDT(l.quantity * l.price)}`
      ),
      '',
      `${taxLabel} (${invoice.vatRate}%): ${formatBDT(invoice.vat)}`,
      `সর্বমোট: ${formatBDT(invoice.total)}`,
      walletLines ? `\nপেমেন্ট মাধ্যম: ${walletLines}` : '',
      '',
      profile?.invoiceFooterNote?.trim() || `ধন্যবাদান্তে,\n${company}`,
    ]
      .filter((line) => line !== undefined)
      .join('\n');

    return {
      subject,
      body,
      suggestedFilename: sanitizePdfFilename(invoice.invoiceNumber),
    };
  }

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
  replyTo?: string;
  attachment?: {
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
  };
}): string {
  const cleanTo = sanitizeEmailHeader(params.to);
  if (!SIMPLE_EMAIL_REGEX.test(cleanTo)) {
    throw new Error('Enter a valid recipient email address.');
  }

  const cleanSubject = sanitizeEmailHeader(params.subject) || 'Invoice';
  const cleanBody = params.body.trim();
  if (!cleanBody) {
    throw new Error('Email message body cannot be empty.');
  }

  const cleanReplyTo = params.replyTo
    ? sanitizeEmailHeader(params.replyTo)
    : undefined;
  const replyToHeader =
    cleanReplyTo && SIMPLE_EMAIL_REGEX.test(cleanReplyTo)
      ? [`Reply-To: ${cleanReplyTo}`]
      : [];

  const encodedSubject = encodeRfc2047Subject(cleanSubject);
  const textPartBase64 = wrapBase64(
    bytesToBase64(new TextEncoder().encode(cleanBody))
  );

  if (!params.attachment) {
    return [
      `To: ${cleanTo}`,
      ...replyToHeader,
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
    ...replyToHeader,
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
    replyTo?: string;
    invoice?: Invoice | null;
    profile?: UserBusinessProfile | null;
    attachPdf?: boolean;
    pdfBytesOverride?: Uint8Array;
    pdfFilenameOverride?: string;
  }
): Promise<SendInvoicePdfResult> {
  const safeToken = assertWorkspaceTokenPresent(token, 'Gmail');
  const shouldAttachPdf = Boolean(
    params.attachPdf && (params.invoice || params.pdfBytesOverride)
  );

  let attachment:
    | { filename: string; mimeType: 'application/pdf'; bytes: Uint8Array }
    | undefined;

  if (shouldAttachPdf && params.pdfBytesOverride) {
    attachment = {
      filename: sanitizePdfFilename(
        (params.pdfFilenameOverride || params.invoice?.invoiceNumber || 'invoice').replace(
          /\.pdf$/i,
          ''
        )
      ),
      mimeType: 'application/pdf',
      bytes: params.pdfBytesOverride,
    };
  } else if (shouldAttachPdf && params.invoice) {
    const generated = createInvoicePdfAttachment(
      params.invoice,
      params.profile || null
    );
    attachment = {
      filename: generated.filename,
      mimeType: generated.mimeType,
      bytes: generated.bytes,
    };
  }

  const rawMime = buildMimeMessageWithPdf({
    to: params.to,
    subject: params.subject,
    body: params.body,
    replyTo: resolveValidReplyTo(params.replyTo, params.profile),
    attachment,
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
    attachmentFilename: attachment?.filename,
    attachmentBytes: attachment?.bytes.byteLength,
  };
}

export async function sendBulkInvoiceRemindersViaGmail(
  token: string,
  targets: BulkReminderTarget[],
  profile: UserBusinessProfile | null,
  locale: Locale = 'en'
): Promise<BulkReminderSendResult> {
  const safeToken = assertWorkspaceTokenPresent(token, 'Gmail');
  const sent: BulkReminderSendResult['sent'] = [];
  const failed: BulkReminderSendResult['failed'] = [];

  for (const item of targets) {
    const cleanTo = sanitizeEmailHeader(item.to);
    try {
      const draft = buildInvoiceEmailDraft(item.invoice, profile, locale);
      const res = await sendInvoicePdfViaGmail(safeToken, {
        to: cleanTo,
        subject: draft.subject,
        body: draft.body,
        invoice: item.invoice,
        profile,
        attachPdf: true,
      });
      sent.push({
        invoiceNumber: item.invoice.invoiceNumber,
        to: cleanTo,
        messageId: res.id,
      });
    } catch (err) {
      failed.push({
        invoiceNumber: item.invoice.invoiceNumber,
        to: cleanTo,
        error: err instanceof Error ? err.message : 'Failed to send email',
      });
    }
  }

  return { sent, failed };
}
