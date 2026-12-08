// Day-end report: what one shop sold and collected on one Asia/Dhaka calendar
// day, computed only from the ledger the app already loads (the shop's own
// invoices, payment receipts, and credit notes). No second ledger, no writes.
//
// A9 (Fahad approved): a credit note is a separate minus line on the day it is
// issued. Closed days never change. Refunds reduce collections by method on
// that issue day. Net sales = gross sales that day minus credit notes issued
// that day. Cancelled invoices are out of dues.
import type { CreditNote, Invoice, Payment, PaymentMethod } from '../types';
import {
  completedReceipts,
  PAYMENT_METHODS,
  sumCollectedByMethod,
  sumRefundedByMethod,
} from './paymentCollections.ts';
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

/**
 * UTC bounds for one Dhaka calendar day, for server-side range queries.
 * Dhaka has been a fixed UTC+06:00 since 2010; buildDayEndReport still
 * re-filters with dhakaDay() so the bounds only need to be a superset.
 */
export function dhakaDayRange(day: string): { startIso: string; endIso: string } {
  const start = new Date(`${day}T00:00:00+06:00`);
  const end = new Date(start.getTime() + 86_400_000);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

export interface DayEndReport {
  day: string;
  /** Gross total of invoices issued (created) on the day, paid or on credit. */
  salesTotal: number;
  /** Sum of credit notes issued on the day (minus line). */
  creditNotesTotal: number;
  /** Gross sales minus credit notes issued that day. */
  netSalesTotal: number;
  invoiceCount: number;
  creditNoteCount: number;
  /** Completed receipts recorded on the day, minus refunds from credit notes issued that day. */
  collectedTotal: number;
  collectedByMethod: Record<PaymentMethod, number>;
  /** Refund totals by method from credit notes issued that day. */
  refundedByMethod: Record<PaymentMethod, number>;
  paymentCount: number;
  /**
   * What is still unpaid NOW on the invoices issued that day. Cancelled
   * invoices contribute zero. For a past day this is the current balance, not
   * a historical closing balance.
   */
  remainingOnDayInvoices: number;
  invoices: Invoice[];
  payments: Payment[];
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

  const dayCreditNotes = creditNotes
    .filter((cn) => dhakaDay(cn.createdAt) === day)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const dayPayments = completedReceipts(
    payments.filter(
      (p) => !p.needsReview && p.status === 'completed' && dhakaDay(p.createdAt) === day
    )
  ).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  // Gross receipts for the day, then the shared refund rule (same as all-time).
  const grossByMethod = sumCollectedByMethod(dayPayments);
  const refundedByMethod = sumRefundedByMethod(dayCreditNotes);
  // collectedByMethod stays net-after-refunds so existing day-end cards/tests hold.
  const collectedByMethod = {
    cash: fromCents(toCents(grossByMethod.cash) - toCents(refundedByMethod.cash)),
    bkash: fromCents(toCents(grossByMethod.bkash) - toCents(refundedByMethod.bkash)),
    nagad: fromCents(toCents(grossByMethod.nagad) - toCents(refundedByMethod.nagad)),
  };

  const salesTotal = sum(dayInvoices, (inv) => inv.total);
  const creditNotesTotal = sum(dayCreditNotes, (cn) => cn.total);
  const grossCollected = sum(dayPayments, (p) => p.amount);
  const refundedTotal =
    toCents(refundedByMethod.cash) +
    toCents(refundedByMethod.bkash) +
    toCents(refundedByMethod.nagad);

  return {
    day,
    salesTotal,
    creditNotesTotal,
    netSalesTotal: fromCents(toCents(salesTotal) - toCents(creditNotesTotal)),
    invoiceCount: dayInvoices.length,
    creditNoteCount: dayCreditNotes.length,
    collectedTotal: fromCents(toCents(grossCollected) - refundedTotal),
    collectedByMethod,
    refundedByMethod,
    paymentCount: dayPayments.length,
    remainingOnDayInvoices: sum(dayInvoices, due),
    invoices: dayInvoices,
    payments: dayPayments,
    creditNotes: dayCreditNotes,
  };
}

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'Cash',
  bkash: 'bKash',
  nagad: 'Nagad',
};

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
    ['Credit notes issued (BDT)', report.creditNotesTotal],
    ['Net sales (BDT)', report.netSalesTotal],
    ['Invoices issued', report.invoiceCount],
    ['Credit notes', report.creditNoteCount],
    ['Collected after refunds (BDT)', report.collectedTotal],
    ...PAYMENT_METHODS.map((m) => [
      `Collected ${METHOD_LABEL[m]} (BDT)`,
      report.collectedByMethod[m],
    ]),
    ...PAYMENT_METHODS.map((m) => [
      `Refunded ${METHOD_LABEL[m]} (BDT)`,
      report.refundedByMethod[m],
    ]),
    ['Payments', report.paymentCount],
    [
      isToday
        ? "Remaining balance on today's invoices (BDT)"
        : "Current remaining balance on this day's invoices as of export (BDT)",
      report.remainingOnDayInvoices,
    ],
    [],
    [
      'Date',
      'Time',
      'Transaction ID',
      'Invoice Number',
      'Customer Name',
      'Method',
      'Amount (BDT)',
    ],
    ...report.payments.map((p) => [
      dhakaDay(p.createdAt),
      dhakaTime(p.createdAt),
      p.transactionId,
      p.invoiceNumber,
      p.customerName,
      METHOD_LABEL[p.method],
      p.amount,
    ]),
    [],
    [
      'Date',
      'Time',
      'Credit Note',
      'Invoice Number',
      'Customer Name',
      'Refund Method',
      'Total (BDT)',
      'Refunded (BDT)',
    ],
    ...report.creditNotes.map((cn) => [
      dhakaDay(cn.createdAt),
      dhakaTime(cn.createdAt),
      cn.number,
      cn.invoiceNumber,
      cn.customerName,
      cn.refundMethod ? METHOD_LABEL[cn.refundMethod] : '',
      cn.total,
      cn.collected,
    ]),
  ];
  return '\uFEFF' + rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
}
