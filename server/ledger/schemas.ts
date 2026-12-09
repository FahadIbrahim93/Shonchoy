import { z } from 'zod';

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const requestId = z.string().trim().min(1).max(256);
const paymentMethod = z.enum(['cash', 'bkash', 'nagad']);
const money = z.number().finite().gt(0).max(2_000_000_000);
const nonNegInt = z.number().int().min(0).max(10_000_000);
const positiveInt = z.number().int().positive().max(10_000_000);

export const saleBodySchema = z.object({
  requestId,
  customerId: id.optional(),
  customerName: z.string().trim().min(1).max(160),
  customerPhone: z.string().max(40).optional(),
  customerEmail: z.string().max(254).optional(),
  customerAddress: z.string().max(300).optional(),
  items: z
    .array(
      z.object({
        itemId: id,
        quantity: positiveInt,
      })
    )
    .min(1)
    .max(50),
  // Client vatRate is ignored; the server owns VAT (launch: always 0).
  paid: z.boolean(),
  paymentMethod: paymentMethod.optional(),
  transactionId: z.string().max(64).optional(),
  expectedTotal: money.optional(),
});

export const paymentBodySchema = z.object({
  invoiceId: id,
  method: paymentMethod,
  transactionId: z.string().trim().min(1).max(64),
  amount: money,
});

export const cancelBodySchema = z.object({
  requestId,
  reason: z.string().trim().max(300).optional(),
  refundMethod: paymentMethod.optional(),
});

/** Count/opening: absolute quantity with expectedFrom compare-and-set. */
const stockCountSchema = z.object({
  requestId,
  itemId: id,
  reason: z.enum(['count', 'opening']),
  expectedFrom: nonNegInt,
  quantity: nonNegInt,
});

/** Damage/received: signed delta applied to live quantity. */
const stockDeltaSchema = z.object({
  requestId,
  itemId: id,
  reason: z.enum(['damage', 'received']),
  delta: z.number().int().min(-10_000_000).max(10_000_000).refine((n) => n !== 0, {
    message: 'delta must be non-zero',
  }),
});

export const stockAdjustBodySchema = z.union([stockCountSchema, stockDeltaSchema]);

export const createItemBodySchema = z.object({
  requestId,
  name: z.string().trim().min(1).max(160),
  sku: z.string().trim().min(1).max(64),
  category: z.string().trim().max(80).optional(),
  quantity: nonNegInt,
  price: money,
  lowStockThreshold: z.number().int().min(1).max(1_000_000).optional().default(5),
});

export const archiveBodySchema = z.object({
  requestId,
});

const calendarDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (value) =>
      !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime()) &&
      new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value,
    'day must be a real calendar date'
  );

export const dayEndQuerySchema = z.object({
  day: calendarDay,
});

export type SaleBody = z.infer<typeof saleBodySchema>;
export type PaymentBody = z.infer<typeof paymentBodySchema>;
export type CancelBody = z.infer<typeof cancelBodySchema>;
export type StockAdjustBody = z.infer<typeof stockAdjustBodySchema>;
export type CreateItemBody = z.infer<typeof createItemBodySchema>;
export type ArchiveBody = z.infer<typeof archiveBodySchema>;
export type DayEndQuery = z.infer<typeof dayEndQuerySchema>;
