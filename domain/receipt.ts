/**
 * Customer receipts: one model, three outputs.
 * - 58 mm and 80 mm thermal paper (components/invoices/ReceiptPrint.tsx),
 * - A4 keeps using the full invoice sheet,
 * - plain text for WhatsApp (receiptText + whatsappLink).
 *
 * Everything here is pure so it can be tested without a browser.
 */
import type { Invoice, Locale, PaymentMethod, UserBusinessProfile } from '../types';
import { collectedTaka } from './invoiceMath.ts';

export type ReceiptPaper = '58' | '80' | 'a4';
export const RECEIPT_PAPERS: readonly ReceiptPaper[] = ['58', '80', 'a4'];
export const RECEIPT_PAPER_KEY = 'shonchoy_receipt_paper_v1';
export const DEFAULT_RECEIPT_PAPER: ReceiptPaper = '58';

/** Printable width in millimetres for each thermal paper (printers keep a margin). */
export const THERMAL_PRINT_WIDTH_MM: Record<'58' | '80', number> = { '58': 48, '80': 72 };

export function isReceiptPaper(value: unknown): value is ReceiptPaper {
  return value === '58' || value === '80' || value === 'a4';
}

/** The paper this device last used; a damaged or missing value falls back to 58 mm. */
export function readReceiptPaper(storage: Pick<Storage, 'getItem'> | null | undefined): ReceiptPaper {
  try {
    const value = storage?.getItem(RECEIPT_PAPER_KEY);
    return isReceiptPaper(value) ? value : DEFAULT_RECEIPT_PAPER;
  } catch {
    return DEFAULT_RECEIPT_PAPER;
  }
}

export function saveReceiptPaper(storage: Pick<Storage, 'setItem'> | null | undefined, paper: ReceiptPaper): void {
  try {
    storage?.setItem(RECEIPT_PAPER_KEY, paper);
  } catch {
    // Private mode or full storage: the choice just is not remembered.
  }
}

const LABELS = {
  en: {
    receipt: 'Receipt',
    cancelled: 'CANCELLED',
    invoice: 'Invoice',
    date: 'Date',
    customer: 'Customer',
    soldBy: 'Sold by',
    subtotal: 'Subtotal',
    total: 'Total',
    paid: 'Paid',
    due: 'Due',
    paidBy: 'Paid by',
    binTin: 'BIN/TIN',
    thanks: 'Thank you for shopping with us.',
    walkIn: 'Walk-in customer',
    methods: { cash: 'Cash', bkash: 'bKash', nagad: 'Nagad' } as Record<PaymentMethod, string>,
  },
  bn: {
    receipt: 'রসিদ',
    cancelled: 'বাতিল',
    invoice: 'ইনভয়েস',
    date: 'তারিখ',
    customer: 'গ্রাহক',
    soldBy: 'বিক্রি করেছেন',
    subtotal: 'উপমোট',
    total: 'মোট',
    paid: 'পরিশোধ',
    due: 'বাকি',
    paidBy: 'পরিশোধের মাধ্যম',
    binTin: 'BIN/TIN',
    thanks: 'আমাদের দোকান থেকে কেনার জন্য ধন্যবাদ।',
    walkIn: 'সাধারণ গ্রাহক',
    methods: { cash: 'ক্যাশ', bkash: 'বিকাশ', nagad: 'নগদ' } as Record<PaymentMethod, string>,
  },
} as const;

export type ReceiptLine = { name: string; quantity: number; price: number; total: number };
export type ReceiptTotal = { label: string; amount: number; strong?: boolean };

export type Receipt = {
  locale: Locale;
  title: string;
  shopName: string;
  shopLines: string[];
  number: { label: string; value: string };
  date: { label: string; value: string };
  customer: { label: string; value: string; phone?: string };
  soldBy?: { label: string; value: string };
  cancelled?: string;
  lines: ReceiptLine[];
  totals: ReceiptTotal[];
  paidBy?: { label: string; value: string };
  wallets: string[];
  footer: string[];
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Taka with Latin digits and no trailing ".00", e.g. ৳1,250 or ৳12.5. */
export function receiptMoney(amount: number): string {
  return `৳${round2(amount).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

/** Date and time in Dhaka, e.g. "11 Dec 2026, 3:05 PM". */
export function receiptDate(iso: string, locale: Locale): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleString(locale === 'bn' ? 'bn-BD' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Dhaka',
  });
}

export function buildReceipt(
  invoice: Invoice,
  profile: Partial<UserBusinessProfile> | null | undefined,
  locale: Locale
): Receipt {
  const l = LABELS[locale];
  const actor = invoice as Invoice & { soldByRole?: string; soldByName?: string };
  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const shopName = text(profile?.businessName) || 'Shonchoy';
  const shopLines = [
    text(profile?.businessAddress),
    text(profile?.businessPhone),
    text(profile?.binOrTin) ? `${l.binTin}: ${text(profile?.binOrTin)}` : '',
  ].filter(Boolean);

  const lines = invoice.items.map((line) => ({
    name: text(line.name) || '—',
    quantity: line.quantity,
    price: line.price,
    total: round2(line.quantity * line.price),
  }));

  const taxLabel = text(profile?.taxLabel) || (locale === 'bn' ? 'ভ্যাট' : 'VAT');
  const collected = invoice.cancelled ? 0 : collectedTaka(invoice);
  const due = invoice.cancelled ? 0 : Math.max(0, round2(invoice.total - collected));
  const totals: ReceiptTotal[] = [];
  // Only show a subtotal and tax when there is tax; at launch the server charges none.
  if (invoice.vat > 0) {
    totals.push({ label: l.subtotal, amount: invoice.subtotal });
    totals.push({ label: `${taxLabel} (${invoice.vatRate}%)`, amount: invoice.vat });
  }
  totals.push({ label: l.total, amount: invoice.total, strong: true });
  if (!invoice.cancelled) {
    totals.push({ label: l.paid, amount: collected });
    if (due > 0) totals.push({ label: l.due, amount: due, strong: true });
  }

  const wallets = [
    text(profile?.bkashNumber) ? `bKash: ${text(profile?.bkashNumber)}` : '',
    text(profile?.nagadNumber) ? `Nagad: ${text(profile?.nagadNumber)}` : '',
  ].filter(Boolean);

  return {
    locale,
    title: l.receipt,
    shopName,
    shopLines,
    number: { label: l.invoice, value: invoice.invoiceNumber },
    date: { label: l.date, value: receiptDate(invoice.createdAt, locale) },
    customer: {
      label: l.customer,
      value: text(invoice.customerName) || l.walkIn,
      phone: text(invoice.customerPhone) || undefined,
    },
    soldBy:
      actor.soldByRole === 'cashier' && text(actor.soldByName)
        ? { label: l.soldBy, value: text(actor.soldByName) }
        : undefined,
    cancelled: invoice.cancelled ? l.cancelled : undefined,
    lines,
    totals,
    paidBy:
      !invoice.cancelled && collected > 0 && invoice.paymentMethod
        ? { label: l.paidBy, value: l.methods[invoice.paymentMethod] ?? invoice.paymentMethod }
        : undefined,
    // Wallet numbers help a customer pay what is still due.
    wallets: due > 0 ? wallets : [],
    footer: [text(profile?.invoiceFooterNote), l.thanks].filter(Boolean),
  };
}

/** Plain text for WhatsApp or SMS. WhatsApp shows *text* in bold. */
export function receiptText(receipt: Receipt): string {
  const out: string[] = [`*${receipt.shopName}*`];
  if (receipt.cancelled) out.push(`*${receipt.cancelled}*`);
  out.push(`${receipt.title} · ${receipt.number.value}`);
  out.push(receipt.date.value);
  out.push(`${receipt.customer.label}: ${receipt.customer.value}`);
  if (receipt.soldBy) out.push(`${receipt.soldBy.label}: ${receipt.soldBy.value}`);
  out.push('');
  for (const line of receipt.lines) {
    out.push(`${line.name}`);
    out.push(`  ${line.quantity} × ${receiptMoney(line.price)} = ${receiptMoney(line.total)}`);
  }
  out.push('');
  for (const total of receipt.totals) {
    const value = `${total.label}: ${receiptMoney(total.amount)}`;
    out.push(total.strong ? `*${value}*` : value);
  }
  if (receipt.paidBy) out.push(`${receipt.paidBy.label}: ${receipt.paidBy.value}`);
  if (receipt.wallets.length) out.push(receipt.wallets.join(' | '));
  if (receipt.footer.length) {
    out.push('');
    out.push(...receipt.footer);
  }
  return out.join('\n');
}

/**
 * A Bangladesh mobile number in the international form WhatsApp expects
 * (8801XXXXXXXXX), or null if the text is not one.
 */
export function bdWhatsAppNumber(phone: string | undefined | null): string | null {
  const digits = String(phone ?? '').replace(/[^\d]/g, '');
  const local = digits.startsWith('880') ? digits.slice(3) : digits.startsWith('0') ? digits.slice(1) : digits;
  return /^1[3-9]\d{8}$/.test(local) ? `880${local}` : null;
}

/**
 * wa.me link that opens WhatsApp with the receipt typed in. With a customer
 * number it opens that chat; otherwise WhatsApp asks who to send it to.
 * Nothing is sent until the person presses send in WhatsApp.
 */
export function whatsappLink(text: string, phone?: string | null): string {
  const number = bdWhatsAppNumber(phone);
  return `https://wa.me/${number ?? ''}?text=${encodeURIComponent(text)}`;
}
