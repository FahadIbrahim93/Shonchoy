import type { Invoice } from '../types';

type CollectedSource = {
  amountPaid?: number;
  paid?: boolean;
  total?: number;
};

export function collected(invoice: CollectedSource): number {
  if (typeof invoice.amountPaid === 'number') return invoice.amountPaid;
  return invoice.paid ? Number(invoice.total || 0) : 0;
}

export function due(invoice: Invoice): number {
  if (invoice.cancelled) return 0;
  return Math.max(0, Math.round((invoice.total - collected(invoice)) * 100) / 100);
}
