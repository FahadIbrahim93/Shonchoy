import type { Invoice } from '../types';

export function collected(invoice: Invoice): number {
  return invoice.amountPaid ?? (invoice.paid ? invoice.total : 0);
}

export function due(invoice: Invoice): number {
  // A cancelled invoice (credit note issued) owes nothing.
  if (invoice.cancelled === true) return 0;
  return Math.max(0, Math.round((invoice.total - collected(invoice)) * 100) / 100);
}
