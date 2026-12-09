import type { Invoice } from '../types';
import { collectedTaka } from '../domain/invoiceMath.ts';

export { collectedTaka as collected };

export function due(invoice: Invoice): number {
  if (invoice.cancelled) return 0;
  return Math.max(0, Math.round((invoice.total - collectedTaka(invoice)) * 100) / 100);
}
