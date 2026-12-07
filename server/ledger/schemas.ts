import { z } from 'zod';
import { hasAtMostTwoDecimals, MAX_AMOUNT_TAKA } from '../../domain/money.ts';

// Request schemas. Every object is strict: an unknown key (including any
// `uid` or `ownerId`) is refused with 400, so a body can never name a shop.
// The owner always comes from the verified ID token.

/** Sale lines are capped at 50 (main's invoice rule). A sale writes about 3N+7 documents (N items, up to 2N movements). */
export const MAX_SALE_LINES = 50;

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/, 'Invalid identifier.');
const method = z.enum(['cash', 'bkash', 'nagad']);
const optionalText = (max: number) => z.string().trim().max(max).optional();
const requestId = z.string().trim().min(1, 'requestId is required.').max(128);
const taka = (label: string) => z.number()
  .refine(Number.isFinite, `${label} must be a finite number.`)
  .refine((v) => v > 0, `${label} must be positive.`)
  .refine((v) => v <= MAX_AMOUNT_TAKA, `${label} is above the 2,000,000,000 taka limit.`)
  .refine(hasAtMostTwoDecimals, `${label} must have at most two decimals.`);

export const saleRequest = z.strictObject({
  // Required (B2-1): every till call carries a stable form-session id, so a
  // retry after a timeout replays instead of selling twice.
  requestId,
  customerId: id.optional(),
  customerName: z.string().trim().min(1).max(160),
  customerPhone: optionalText(40),
  customerEmail: optionalText(254),
  customerAddress: optionalText(300),
  items: z.array(z.strictObject({
    itemId: id,
    quantity: z.number().int().positive().max(10_000_000),
  })).min(1, 'Add at least one line item.').max(MAX_SALE_LINES, `An invoice can hold at most ${MAX_SALE_LINES} lines.`),
  // Not trusted: the server prices VAT from the owner's saved defaultVatRate.
  // When sent, it must equal that saved rate or the sale is refused.
  vatRate: z.number().min(0).max(100).optional(),
  paid: z.boolean(),
  paymentMethod: method.optional(),
  transactionId: optionalText(64),
  expectedTotal: taka('expectedTotal').optional(),
});

export const paymentRequest = z.strictObject({
  invoiceId: id,
  method,
  transactionId: z.string().trim().min(1, 'Transaction ID is required.').max(64),
  amount: taka('amount'),
});

export const cancelRequest = z.strictObject({
  requestId,
  invoiceId: id,
  reason: z.string().trim().min(3, 'Give a reason of at least 3 characters.').max(300),
  refundMethod: method.optional(),
});

// C1: a count states the quantity the owner saw before counting
// (`expectedFrom`), and is refused if the shelf moved since. Damage and
// received goods are signed deltas, so they compose with concurrent sales.
export const stockAdjustmentRequest = z.discriminatedUnion('kind', [
  z.strictObject({
    requestId,
    itemId: id,
    kind: z.literal('count'),
    expectedFrom: z.number().int().min(0).max(10_000_000),
    quantity: z.number().int().min(0).max(10_000_000),
    note: optionalText(200),
  }),
  z.strictObject({
    requestId,
    itemId: id,
    kind: z.literal('damage'),
    delta: z.number().int().min(-10_000_000).max(-1),
    note: optionalText(200),
  }),
  z.strictObject({
    requestId,
    itemId: id,
    kind: z.literal('received'),
    delta: z.number().int().min(1).max(10_000_000),
    note: optionalText(200),
  }),
]);

export const itemCreateRequest = z.strictObject({
  requestId,
  name: z.string().trim().min(1).max(160),
  sku: z.string().trim().min(1).max(64),
  category: z.string().trim().max(80).optional(),
  price: taka('price').refine((v) => v <= 100_000_000, 'price is above the 100,000,000 taka item limit.'),
  quantity: z.number().int().min(0).max(10_000_000),
  lowStockThreshold: z.number().int().min(1).max(1_000_000).optional(),
});

export const archiveRequest = z.strictObject({
  requestId,
  id,
});

export type SaleRequest = z.infer<typeof saleRequest>;
export type PaymentRequest = z.infer<typeof paymentRequest>;
export type CancelRequest = z.infer<typeof cancelRequest>;
export type StockAdjustmentRequest = z.infer<typeof stockAdjustmentRequest>;
export type ItemCreateRequest = z.infer<typeof itemCreateRequest>;
export type ArchiveRequest = z.infer<typeof archiveRequest>;
