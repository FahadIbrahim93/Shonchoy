// Day-end report: what one shop sold and collected on one Asia/Dhaka calendar
// day, computed only from the ledger the app already loads (the shop's own
// invoices and payment receipts). No second ledger, no writes.
import type { CreditNote, Invoice, Payment, PaymentMethod } from '../types';
import { completedReceipts, PAYMENT_METHODS, sumCollectedByMethod } from './paymentCollections.ts';
import { due } from './invoiceBalance.ts';

export const REPORT_TIME_ZONE = 'Asia/Dhaka';
export { PAYMENT_METHODS } from './paymentCollections.ts';

const dhakaParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: REPORT_TIME_ZONE,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function parts(d: Date): Record<string, string> {
  return Object.fromEntries(dhakaParts.formatToParts(d).map((p) => [p.type, p.value]));
}

/** YYYY-MM-DD of an instant in Asia/Dhaka, whatever the device's own zone is. */
export function dhakaDay(d: Date | string): string {
  const p = parts(typeof d === 'string' ? new Date(d) : d);
  return `${p.year}-${p.month}-${p.day}`;
}

/** HH:MM of an instant in Asia/Dhaka. */
export function dhakaTime(d: Date | string): string {
  const p = parts(typeof d === 'string' ? new Date(d) : d);
  return `${p.hour}:${p.minute}`;
}

export interface DayEndReport {
  day: string;
  /** Gross total of invoices issued (created) on the day, paid or on credit. */
  salesTotal: number;
  invoiceCount: number;
  /** Completed receipts recorded on the day, whatever day their invoice is from. */
  collectedTotal: number;
  collectedByMethod: Record<PaymentMethod, number>;
  paymentCount: number;
  /**
   * What is still unpaid NOW on the invoices issued that day. For a past day
   * this is the current balance, not a historical closing balance.
   */
  remainingOnDayInvoices: number;
  invoices: Invoice[];
  payments: Payment[];
  // Credit notes (decided, design §4.3): a credit note is a separate minus
  // line on the day it is issued, so a closed day never changes. A same-day
  // cancel nets to zero; a later cancel shows as a minus on the later day.
  /** Credit notes issued on the day. */
  creditNoteCount: number;
  /** Sum of those credit notes' invoice totals (shown as a minus line). */
  creditNoteTotal: number;
  /** salesTotal - creditNoteTotal. */
  netSalesTotal: number;
  /** Money refunded on the day, by the method chosen on the credit note. */
  refundedByMethod: Record<PaymentMethod, number>;
  refundedTotal: number;
  /** collected - refunded, per method and in total. */
  netCollectedByMethod: Record<PaymentMethod, number>;
  netCollectedTotal: number;
  /** Cash expected in the drawer from the day's activity: net cash. */
  drawerCash: number;
  creditNotes: CreditNote[];
}

const toCents = (amount: number) => Math.round((Number(amount) || 0) * 100);
const fromCents = (cents: number) => cents / 100;
const sum = <T>(list: T[], pick: (x: T) => number) =>
  fromCents(list.reduce((s, x) => s + toCents(pick(x)), 0));

export function buildDayEndReport(
  day: string,
  invoices: Invoice[],
  payments: Payment[],
  creditNotes: CreditNote[] = []
): DayEndReport {
  const dayInvoices = invoices
    .filter((inv) => dhakaDay(inv.createdAt) === day)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const dayPayments = completedReceipts(payments.filter((p) => !p.needsReview && p.status === 'completed' && dhakaDay(p.createdAt) === day))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const collectedByMethod = sumCollectedByMethod(dayPayments);

  const seenNotes = new Set<string>();
  const dayNotes = creditNotes
    .filter((note) => dhakaDay(note.createdAt) === day && !seenNotes.has(note.id) && seenNotes.add(note.id))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const refundCents = { cash: 0, bkash: 0, nagad: 0 };
  for (const note of dayNotes) {
    // An unpaid cancel refunds nothing; a part-paid cancel refunds only what was collected.
    if (note.refundMethod && toCents(note.collected) > 0) refundCents[note.refundMethod] += toCents(note.collected);
  }
  const refundedByMethod = { cash: fromCents(refundCents.cash), bkash: fromCents(refundCents.bkash), nagad: fromCents(refundCents.nagad) };
  const netCollectedByMethod = {
    cash: fromCents(toCents(collectedByMethod.cash) - refundCents.cash),
    bkash: fromCents(toCents(collectedByMethod.bkash) - refundCents.bkash),
    nagad: fromCents(toCents(collectedByMethod.nagad) - refundCents.nagad),
  };
  const salesCents = dayInvoices.reduce((s, inv) => s + toCents(inv.total), 0);
  const creditCents = dayNotes.reduce((s, note) => s + toCents(note.total), 0);
  const collectedCents = dayPayments.reduce((s, p) => s + toCents(p.amount), 0);
  const refundedTotalCents = refundCents.cash + refundCents.bkash + refundCents.nagad;

  return {
    day,
    salesTotal: sum(dayInvoices, (inv) => inv.total),
    invoiceCount: dayInvoices.length,
    collectedTotal: sum(dayPayments, (p) => p.amount),
    collectedByMethod,
    paymentCount: dayPayments.length,
    remainingOnDayInvoices: sum(dayInvoices, due),
    invoices: dayInvoices,
    payments: dayPayments,
    creditNoteCount: dayNotes.length,
    creditNoteTotal: fromCents(creditCents),
    netSalesTotal: fromCents(salesCents - creditCents),
    refundedByMethod,
    refundedTotal: fromCents(refundedTotalCents),
    netCollectedByMethod,
    netCollectedTotal: fromCents(collectedCents - refundedTotalCents),
    drawerCash: netCollectedByMethod.cash,
    creditNotes: dayNotes,
  };
}

export const METHOD_LABEL: Record<PaymentMethod, string> = { cash: 'Cash', bkash: 'bKash', nagad: 'Nagad' };

function escapeCsvCell(value: string | number | undefined | null): string {
  const raw = value == null ? '' : String(value);
  // Formula-injection guard for text. A number (for example a minus credit-note
  // line) is written as a plain number so spreadsheets can add it up.
  const str = typeof value !== 'number' && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export function dayEndCsvFileName(day: string): string {
  return `shonchoy-day-end-${day}.csv`;
}

/** Summary rows, a blank line, then one row per receipt, all in Asia/Dhaka time. */
export function dayEndCsv(report: DayEndReport, isToday: boolean): string {
  const rows: (string | number)[][] = [
    ['Day-end report', report.day],
    ['Time zone', REPORT_TIME_ZONE],
    ['Gross sales invoiced (BDT)', report.salesTotal],
    ['Invoices issued', report.invoiceCount],
    ['Collected (BDT)', report.collectedTotal],
    ...PAYMENT_METHODS.map((m) => [`Collected ${METHOD_LABEL[m]} (BDT)`, report.collectedByMethod[m]]),
    ['Payments', report.paymentCount],
    [isToday
      ? 'Remaining balance on today\'s invoices (BDT)'
      : 'Current remaining balance on this day\'s invoices as of export (BDT)',
      report.remainingOnDayInvoices],
    // Credit-note lines appear only on a day that has credit notes, so a day
    // without them exports exactly as before.
    ...(report.creditNoteCount ? [
      ['Credit notes issued', report.creditNoteCount],
      ['Credit notes (BDT)', -report.creditNoteTotal],
      ['Net sales (BDT)', report.netSalesTotal],
      ...PAYMENT_METHODS.map((m) => [`Refunded ${METHOD_LABEL[m]} (BDT)`, -report.refundedByMethod[m]]),
      ...PAYMENT_METHODS.map((m) => [`Net collected ${METHOD_LABEL[m]} (BDT)`, report.netCollectedByMethod[m]]),
      ['Net collected (BDT)', report.netCollectedTotal],
      ['Drawer cash = net cash (BDT)', report.drawerCash],
      [],
      ['Credit note', 'Invoice Number', 'Time', 'Total (BDT)', 'Refunded (BDT)', 'Refund method'],
      ...report.creditNotes.map((note) => [
        note.number, note.invoiceNumber, dhakaTime(note.createdAt), -note.total,
        note.refundMethod ? -note.collected : 0, note.refundMethod ? METHOD_LABEL[note.refundMethod] : '',
      ]),
    ] : []),
    [],
    ['Date', 'Time', 'Transaction ID', 'Invoice Number', 'Customer Name', 'Method', 'Amount (BDT)'],
    ...report.payments.map((p) => [
      dhakaDay(p.createdAt),
      dhakaTime(p.createdAt),
      p.transactionId,
      p.invoiceNumber,
      p.customerName,
      METHOD_LABEL[p.method],
      p.amount,
    ]),
  ];
  return '\uFEFF' + rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
}
