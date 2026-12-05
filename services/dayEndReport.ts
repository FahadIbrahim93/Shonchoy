// Day-end report: what one shop sold and collected on one Asia/Dhaka calendar
// day, computed only from the ledger the app already loads (the shop's own
// invoices and payment receipts). No second ledger, no writes.
import type { Invoice, Payment, PaymentMethod } from '../types';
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
}

const toCents = (amount: number) => Math.round((Number(amount) || 0) * 100);
const fromCents = (cents: number) => cents / 100;
const sum = <T>(list: T[], pick: (x: T) => number) =>
  fromCents(list.reduce((s, x) => s + toCents(pick(x)), 0));

export function buildDayEndReport(
  day: string,
  invoices: Invoice[],
  payments: Payment[]
): DayEndReport {
  const dayInvoices = invoices
    .filter((inv) => dhakaDay(inv.createdAt) === day)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const dayPayments = completedReceipts(payments.filter((p) => !p.needsReview && p.status === 'completed' && dhakaDay(p.createdAt) === day))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const collectedByMethod = sumCollectedByMethod(dayPayments);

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
  };
}

export const METHOD_LABEL: Record<PaymentMethod, string> = { cash: 'Cash', bkash: 'bKash', nagad: 'Nagad' };

function escapeCsvCell(value: string | number | undefined | null): string {
  const raw = value == null ? '' : String(value);
  const str = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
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
