import { fromPoisha, toPoisha } from './money.ts';

export type PricedLine = {
  quantity: number;
  price: number;
};

export type InvoiceTotals = {
  subtotalPoisha: number;
  vatPoisha: number;
  totalPoisha: number;
  subtotal: number;
  vat: number;
  vatRate: number;
  total: number;
};

/**
 * VAT percent for a new shop, and the rate the server charges on every sale at
 * launch (server/ledger/sale.ts stores vatRate 0 and ignores the body rate).
 * Fahad decided (8 Dec 2026) that new shops start at 0% VAT, with VAT off by
 * default. Used by the profile defaults, Settings, onboarding and both sale
 * screens so the total shown is the total the server stores.
 */
export const DEFAULT_VAT_RATE = 0;

/**
 * VAT percent the server charges for a sale. Launch policy: always 0, whatever
 * the shop saved as its Settings Default VAT Rate (that setting is kept, not
 * charged).
 */
export const SERVER_SALE_VAT_RATE = 0;

/** Clamp a VAT percent to two decimals in [0, 100], matching the client store. */
export function normalizeVatRate(vatRate: number): number {
  const num = Number(vatRate);
  if (!Number.isFinite(num)) return 0;
  return Math.round(Math.min(100, Math.max(0, num)) * 100) / 100;
}

export function lineTotalPoisha(quantity: number, unitPriceTaka: number): number {
  const qty = Math.trunc(quantity);
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  return qty * toPoisha(unitPriceTaka);
}

/**
 * Totals in whole poisha. Subtotal is the sum of per-line poisha so float noise
 * cannot accumulate across lines. VAT follows the client formula on the rounded
 * subtotal (no fiscal-year / VAT-registered mode).
 */
export function computeInvoiceTotals(
  lines: readonly PricedLine[],
  vatRatePercent = 0
): InvoiceTotals {
  const subtotalPoisha = lines.reduce(
    (sum, line) => sum + lineTotalPoisha(line.quantity, line.price),
    0
  );
  const vatRate = normalizeVatRate(vatRatePercent);
  const subtotal = fromPoisha(subtotalPoisha);
  const vat = Math.round(subtotal * (vatRate / 100) * 100) / 100;
  const vatPoisha = toPoisha(vat);
  const totalPoisha = subtotalPoisha + vatPoisha;
  return {
    subtotalPoisha,
    vatPoisha,
    totalPoisha,
    subtotal,
    vat,
    vatRate,
    total: fromPoisha(totalPoisha),
  };
}

/** Remaining due on an invoice in whole poisha (never negative). */
export function duePoisha(totalTaka: number, amountPaidTaka: number): number {
  return Math.max(0, toPoisha(totalTaka) - toPoisha(amountPaidTaka));
}

export type CollectedSource = {
  amountPaid?: number;
  paid?: boolean;
  total?: number;
};

/** Collected Taka, tolerating legacy rows that predate amountPaid. */
export function collectedTaka(invoice: CollectedSource): number {
  if (typeof invoice.amountPaid === 'number') return invoice.amountPaid;
  return invoice.paid ? Number(invoice.total || 0) : 0;
}
