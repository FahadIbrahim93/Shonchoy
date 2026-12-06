// Money is counted in whole poisha (1 taka = 100 poisha). Every sum, cap and
// comparison in the server ledger runs on integers, so rounding can never let
// a payment slip past a total or leave a one-poisha ghost due.
//
// Stored form (unchanged from main): Firestore documents keep decimal taka in
// `price`, `subtotal`, `vat`, `total`, `amountPaid` and receipt `amount`, so the
// browser, exports and restore keep working. The server converts at the
// boundary: read with toPoisha(), compute in integers, write fromPoisha()
// (an exact poisha / 100). Never store poisha in a taka field.

export type Poisha = number;

/** The largest invoice total or payment the ledger accepts, in taka. */
export const MAX_AMOUNT_TAKA = 2_000_000_000;
export const MAX_AMOUNT_POISHA: Poisha = MAX_AMOUNT_TAKA * 100;

export function toPoisha(taka: number): Poisha {
  const value = Number(taka);
  if (!Number.isFinite(value)) throw new RangeError('Amount must be a finite number.');
  return Math.round(value * 100);
}

/** True when a taka amount has at most two decimals (allowing float noise). */
export function hasAtMostTwoDecimals(taka: number): boolean {
  const value = Number(taka);
  if (!Number.isFinite(value)) return false;
  return Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
}

/** Like toPoisha, but refuses negative, non-finite, over-cap or sub-poisha amounts. */
export function toPoishaStrict(taka: number): Poisha {
  const value = Number(taka);
  if (!Number.isFinite(value) || value < 0) throw new RangeError('Amount must be a finite, non-negative number.');
  if (!hasAtMostTwoDecimals(value)) throw new RangeError('Amount must have at most two decimals.');
  const poisha = Math.round(value * 100);
  if (poisha > MAX_AMOUNT_POISHA) throw new RangeError('Amount is above the 2,000,000,000 taka limit.');
  return poisha;
}

export function fromPoisha(poisha: Poisha): number {
  return poisha / 100;
}

export function sumPoisha(values: Iterable<Poisha>): Poisha {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

/** A VAT percentage (0 to 100, at most two decimals) as basis points: 7.5% -> 750. */
export function vatRateToBps(ratePercent: number): number {
  const value = Number(ratePercent);
  if (!Number.isFinite(value) || value < 0 || value > 100 || !hasAtMostTwoDecimals(value)) {
    throw new RangeError('VAT rate must be between 0% and 100% with at most two decimals.');
  }
  return Math.round(value * 100);
}

/**
 * VAT on a subtotal, rounded once per invoice, half up (Math.round on a
 * non-negative value): round(subtotalPoisha * rateBps / 10000).
 */
export function vatPoisha(subtotal: Poisha, rateBps: number): Poisha {
  return Math.round((subtotal * rateBps) / 10_000);
}

export function formatTaka(poisha: Poisha): string {
  return `৳${(poisha / 100).toFixed(2)}`;
}
