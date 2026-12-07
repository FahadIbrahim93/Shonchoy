import { computeInvoiceTotals, duePoisha } from './invoiceMath.ts';
import { toPoisha } from './money.ts';

export type InvariantInvoice = {
  id: string;
  invoiceNumber?: string;
  items?: Array<{ quantity?: number; price?: number }>;
  subtotal?: number;
  vat?: number;
  vatRate?: number;
  total?: number;
  amountPaid?: number;
  paid?: boolean;
  cancelled?: boolean;
};

export type InvariantPayment = {
  id: string;
  invoiceId?: string;
  amount?: number;
};

export type InvariantItem = {
  id: string;
  sku?: string;
  quantity?: number;
};

export type InvariantMovement = {
  id: string;
  itemId?: string;
  kind?: string;
  to?: number;
  createdAt?: { toMillis?: () => number } | string | number | null;
};

export type InvariantFinding = {
  code: string;
  message: string;
  ref?: string;
};

export type ShopSnapshot = {
  ownerId: string;
  invoices: InvariantInvoice[];
  payments: InvariantPayment[];
  items: InvariantItem[];
  movements: InvariantMovement[];
  invoiceCounter?: number | null;
};

function movementTime(value: InvariantMovement['createdAt']): number {
  if (value && typeof value === 'object' && typeof value.toMillis === 'function') {
    return value.toMillis();
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

/** Same-transaction writes share a timestamp; opening must sort before later kinds. */
function movementKindRank(kind: string | undefined): number {
  switch (kind) {
    case 'opening':
      return 0;
    case 'sale':
    case 'adjust':
    case 'cancel':
    case 'restore':
      return 1;
    default:
      return 2;
  }
}

function collectedTaka(invoice: InvariantInvoice): number {
  if (typeof invoice.amountPaid === 'number') return invoice.amountPaid;
  return invoice.paid ? Number(invoice.total || 0) : 0;
}

/**
 * Read-only ledger checks for one shop. Writes nothing.
 * Used by scripts/check-invariants and B-1/B-8 migration evidence.
 */
export function checkShopInvariants(shop: ShopSnapshot): InvariantFinding[] {
  const findings: InvariantFinding[] = [];

  for (const invoice of shop.invoices) {
    const lines = Array.isArray(invoice.items) ? invoice.items : [];
    const recomputed = computeInvoiceTotals(
      lines.map((line) => ({
        quantity: Math.trunc(Number(line.quantity) || 0),
        price: Number(line.price) || 0,
      })),
      Number(invoice.vatRate) || 0
    );
    if (toPoisha(Number(invoice.total) || 0) !== recomputed.totalPoisha) {
      findings.push({
        code: 'invoice-total-mismatch',
        message: `Invoice ${invoice.invoiceNumber || invoice.id} total does not match its lines.`,
        ref: invoice.id,
      });
    }

    const receipts = shop.payments.filter((p) => p.invoiceId === invoice.id);
    const receiptPoisha = receipts.reduce(
      (sum, payment) => sum + toPoisha(Number(payment.amount) || 0),
      0
    );
    const paidPoisha = toPoisha(collectedTaka(invoice));
    if (receiptPoisha !== paidPoisha) {
      findings.push({
        code: 'receipt-sum-mismatch',
        message: `Invoice ${invoice.invoiceNumber || invoice.id} receipts do not sum to amountPaid.`,
        ref: invoice.id,
      });
    }
    if (duePoisha(Number(invoice.total) || 0, collectedTaka(invoice)) < 0) {
      findings.push({
        code: 'overpayment',
        message: `Invoice ${invoice.invoiceNumber || invoice.id} is overpaid.`,
        ref: invoice.id,
      });
    }
    if (paidPoisha > toPoisha(Number(invoice.total) || 0)) {
      findings.push({
        code: 'overpayment',
        message: `Invoice ${invoice.invoiceNumber || invoice.id} amountPaid exceeds total.`,
        ref: invoice.id,
      });
    }
  }

  let maxSequence = 0;
  for (const invoice of shop.invoices) {
    const match = /(\d+)$/.exec(String(invoice.invoiceNumber || ''));
    const parsed = match ? Number(match[1]) : 0;
    if (Number.isFinite(parsed) && parsed > maxSequence) maxSequence = parsed;
  }
  if (
    typeof shop.invoiceCounter === 'number' &&
    Number.isFinite(shop.invoiceCounter) &&
    maxSequence > 0
  ) {
    const counterImplied = 1000 + shop.invoiceCounter;
    if (shop.invoiceCounter > 0 && counterImplied < maxSequence) {
      findings.push({
        code: 'counter-behind',
        message: `Invoice counter ${shop.invoiceCounter} is behind highest number ${maxSequence}.`,
        ref: shop.ownerId,
      });
    }
  }

  for (const item of shop.items) {
    const qty = Math.trunc(Number(item.quantity));
    if (!Number.isFinite(qty) || qty < 0) {
      findings.push({
        code: 'negative-stock',
        message: `Item ${item.sku || item.id} has invalid quantity ${item.quantity}.`,
        ref: item.id,
      });
      continue;
    }
    const chain = shop.movements
      .filter((movement) => movement.itemId === item.id)
      .sort((a, b) => {
        const byTime = movementTime(a.createdAt) - movementTime(b.createdAt);
        if (byTime !== 0) return byTime;
        const byKind = movementKindRank(a.kind) - movementKindRank(b.kind);
        if (byKind !== 0) return byKind;
        return String(a.id).localeCompare(String(b.id));
      });
    if (chain.length > 0) {
      const latest = chain[chain.length - 1];
      if (Math.trunc(Number(latest.to)) !== qty) {
        findings.push({
          code: 'movement-quantity-mismatch',
          message: `Item ${item.sku || item.id} quantity ${qty} does not match latest movement to=${latest.to}.`,
          ref: item.id,
        });
      }
    }
  }

  return findings;
}
