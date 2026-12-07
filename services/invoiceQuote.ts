import { InvoiceMathError, invoiceTotals } from '../domain/invoiceMath.ts';
import { fromPoisha } from '../domain/money.ts';

// The Quick Sale and invoice-form preview use the server's own rounding rule
// (domain/invoiceMath.ts, B2-2), so the total shown at the counter is the
// total the server charges: a half-poisha VAT tie can't cause a 409.

export interface InvoiceQuote {
  subtotal: number;
  vat: number;
  total: number;
}

/** Totals in taka for lines priced from inventory, or null when a line can't be priced. */
export function quoteInvoice(lines: readonly { quantity: number; price: number }[], vatRatePercent: number): InvoiceQuote | null {
  if (!lines.length) return { subtotal: 0, vat: 0, total: 0 };
  try {
    const totals = invoiceTotals(lines, vatRatePercent);
    return { subtotal: fromPoisha(totals.subtotal), vat: fromPoisha(totals.vat), total: fromPoisha(totals.total) };
  } catch (error) {
    if (error instanceof InvoiceMathError) return null;
    throw error;
  }
}
