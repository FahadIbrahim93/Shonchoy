// Invoice numbers are PREFIX-<1000 + sequence>; credit notes are
// CN-<1000 + sequence>. Each sequence comes from a per-shop counter. A ledger
// written before its counter (or restored from a backup) is reconciled against
// the highest stored number. The server only ever advances a counter.
export const INVOICE_SEQUENCE_BASE = 1000;
export const INVOICE_SEQUENCE_MAX = 10_000_000;
export const CREDIT_NOTE_PREFIX = 'CN';

/** Same cleaning as main's services/firestoreStore.ts sanitizeInvoicePrefix. */
export function sanitizeInvoicePrefix(value: unknown): string {
  const cleaned = String(value || '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 24);
  return cleaned || 'INV-2026';
}

export function formatInvoiceNumber(prefix: string, sequence: number): string {
  return `${prefix}-${INVOICE_SEQUENCE_BASE + sequence}`;
}

export function formatCreditNoteNumber(sequence: number): string {
  return `${CREDIT_NOTE_PREFIX}-${INVOICE_SEQUENCE_BASE + sequence}`;
}

/**
 * Highest sequence in a list of stored numbers (main's rule). Numbers that do
 * not parse fall back to the record count, which keeps the next number ahead.
 */
export function maxInvoiceSequence(invoiceNumbers: readonly string[]): number {
  let maxNumber = 0;
  for (const value of invoiceNumbers) {
    const match = /(\d+)$/.exec(String(value || ''));
    const parsed = match ? Number(match[1]) : 0;
    if (Number.isFinite(parsed) && parsed > maxNumber) maxNumber = parsed;
  }
  const fallback = invoiceNumbers.length ? INVOICE_SEQUENCE_BASE + invoiceNumbers.length : 0;
  return Math.max(0, (maxNumber || fallback) - INVOICE_SEQUENCE_BASE);
}
