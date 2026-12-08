import { createHash, randomUUID } from 'node:crypto';
import type { DocumentData } from 'firebase-admin/firestore';
import type { Customer, CustomerAddressEntry } from '../../types.ts';
import { LedgerError, assertNever } from './errors.ts';
import type { StockAdjustReason, StockMovementKind } from './types.ts';

export const INVOICE_SEQUENCE_BASE = 1000;
export const INVOICE_SEQUENCE_MAX = 10_000_000;
export const CREDIT_NOTE_SEQUENCE_BASE = 1000;

export function makeId(prefix: string): string {
  return `${prefix}-${randomUUID()}`;
}

export function fingerprint(parts: unknown): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

export function sanitizeInvoicePrefix(value: unknown): string {
  const cleaned = String(value || '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 24);
  return cleaned || 'INV-2026';
}

export function safeInt(val: number, min: number, max: number): number {
  const n = Math.trunc(Number(val));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function maxInvoiceSequence(invoiceNumbers: string[]): number {
  let maxSeq = 0;
  for (const value of invoiceNumbers) {
    const match = /(\d+)$/.exec(String(value || ''));
    const parsed = match ? Number(match[1]) : 0;
    if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
  }
  return Math.max(
    0,
    (maxSeq || (invoiceNumbers.length ? INVOICE_SEQUENCE_BASE + invoiceNumbers.length : 0)) -
      INVOICE_SEQUENCE_BASE
  );
}

export function maxCreditNoteSequence(numbers: string[]): number {
  let maxSeq = 0;
  for (const value of numbers) {
    const match = /^CN-(\d+)$/i.exec(String(value || '').trim());
    const parsed = match ? Number(match[1]) : 0;
    if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
  }
  return Math.max(
    0,
    (maxSeq || (numbers.length ? CREDIT_NOTE_SEQUENCE_BASE + numbers.length : 0)) -
      CREDIT_NOTE_SEQUENCE_BASE
  );
}

export function customerFromSnap(id: string, data: DocumentData): Customer {
  const history: CustomerAddressEntry[] = Array.isArray(data.addressHistory)
    ? data.addressHistory.map((h: Record<string, unknown>) => ({
        address: String(h.address || ''),
        recordedAt: String(h.recordedAt || new Date().toISOString()),
        note: h.note ? String(h.note) : undefined,
      }))
    : [];
  return {
    id,
    name: String(data.name || ''),
    phone: String(data.phone || ''),
    email:
      typeof data.email === 'string' && data.email.trim() ? data.email.trim() : undefined,
    currentAddress: String(data.currentAddress || ''),
    addressHistory: history,
    createdAt: String(data.createdAt || ''),
    updatedAt: String(data.updatedAt || ''),
  };
}

export function remapCustomerError(error: unknown): never {
  const err = error as { code?: string; message?: string; customerId?: string };
  if (err && typeof err.code === 'string' && err.code.startsWith('shonchoy/customer-')) {
    throw new LedgerError(
      err.code as
        | 'shonchoy/customer-missing'
        | 'shonchoy/customer-phone-conflict'
        | 'shonchoy/customer-email-conflict'
        | 'shonchoy/customer-name-ambiguous',
      err.message ?? 'Customer conflict.',
      409,
      err.customerId ? { customerId: err.customerId } : undefined
    );
  }
  throw error;
}

export function movementKindForAdjust(reason: StockAdjustReason): StockMovementKind {
  switch (reason) {
    case 'opening':
      return 'opening';
    case 'count':
    case 'damage':
    case 'received':
      return 'adjust';
    default: {
      const _exhaustive: never = reason;
      return assertNever(_exhaustive);
    }
  }
}
