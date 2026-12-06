import { MAX_AMOUNT_POISHA, sumPoisha, toPoishaStrict, vatPoisha, vatRateToBps, type Poisha } from './money.ts';

// The one rounding rule for an invoice:
//   line     = integer quantity x unit price in poisha
//   subtotal = sum of lines (poisha)
//   vat      = round(subtotal * rateBps / 10000), half up, once per invoice
//   total    = subtotal + vat
// Against main's float formula (services/firestoreStore.ts createInvoiceAtomic)
// this agrees on subtotal always, and on VAT except when the exact VAT is a
// half poisha: there this rounds up and main's float product can round down,
// so this total is one poisha higher. tests/money.property.test.mjs pins that.

export interface PricedLine {
  quantity: number;
  /** Unit price in taka, as stored on the inventory item. */
  price: number;
}

export interface InvoiceTotals {
  subtotal: Poisha;
  vat: Poisha;
  total: Poisha;
  rateBps: number;
}

export class InvoiceMathError extends RangeError {}

export function invoiceTotals(lines: readonly PricedLine[], vatRatePercent: number): InvoiceTotals {
  let rateBps: number;
  try {
    rateBps = vatRateToBps(vatRatePercent);
  } catch (error) {
    throw new InvoiceMathError((error as Error).message);
  }
  const linePoisha = lines.map((line) => {
    const qty = Number(line.quantity);
    if (!Number.isInteger(qty) || qty <= 0) throw new InvoiceMathError('Quantity must be a positive whole number.');
    let price: Poisha;
    try {
      price = toPoishaStrict(line.price);
    } catch {
      throw new InvoiceMathError('A unit price must be a positive amount with at most two decimals.');
    }
    if (price <= 0) throw new InvoiceMathError('A unit price must be a positive amount with at most two decimals.');
    return price * qty;
  });
  const subtotal = sumPoisha(linePoisha);
  const vat = vatPoisha(subtotal, rateBps);
  const total = subtotal + vat;
  if (!Number.isSafeInteger(total) || total > MAX_AMOUNT_POISHA) {
    throw new InvoiceMathError('This invoice total is above the 2,000,000,000 taka limit.');
  }
  return { subtotal, vat, total, rateBps };
}

/** What a customer still owes, in poisha. Cancelled invoices owe nothing. */
export function duePoisha(invoice: { total: number; amountPaid?: number; paid: boolean; cancelled?: boolean }): Poisha {
  if (invoice.cancelled === true) return 0;
  return Math.max(0, Math.round(Number(invoice.total) * 100) - collectedPoisha(invoice));
}

/** Money taken against an invoice, in poisha (main's rule: amountPaid, else total when paid). */
export function collectedPoisha(invoice: { total: number; amountPaid?: number; paid: boolean }): Poisha {
  if (typeof invoice.amountPaid === 'number') return Math.round(invoice.amountPaid * 100);
  return invoice.paid ? Math.round(Number(invoice.total) * 100) : 0;
}
