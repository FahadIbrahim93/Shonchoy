import { createHash } from 'node:crypto';

/** Hex SHA-256 of a UTF-8 string. Matches the browser subtle.digest hex pattern. */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * Invoice / cancel / stock / archive / item-create retry key.
 * Byte-for-byte with firestoreStore createInvoiceAtomic:
 * `sha256Hex(requestId.trim().slice(0, 128))`.
 */
export function invoiceRequestKey(requestId: string): string {
  return sha256Hex(requestId.trim().slice(0, 128));
}

/**
 * Payment retry key. Matches recordPaymentAtomic:
 * SHA-256 of `transactionId.trim().slice(0, 64).toUpperCase()`.
 */
export function paymentTransactionKey(transactionId: string): string {
  return sha256Hex(transactionId.trim().slice(0, 64).toUpperCase());
}

/** Normalized transaction id stored on receipts (uppercase, max 64). */
export function normalizeTransactionId(transactionId: string): string {
  return transactionId.trim().slice(0, 64).toUpperCase();
}
