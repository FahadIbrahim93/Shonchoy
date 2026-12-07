import { toPoisha } from './money.ts';
import { maxInvoiceSequence } from './invoiceNumber.ts';

// Ledger invariants: facts that must hold for every shop at all times.
// scripts/check-invariants.ts runs these read-only over a shop.

type Row = Record<string, unknown> & { id: string };

export interface LedgerSnapshot {
  invoices: Row[];
  payments: Row[];
  creditNotes: Row[];
  items: Row[];
  stockMovements: Row[];
  invoiceCounter?: number;
  creditNoteCounter?: number;
}

export interface Violation {
  rule:
    | 'receipts-match-collected'
    | 'collected-within-total'
    | 'paid-flag'
    | 'totals-add-up'
    | 'cancelled-has-credit-note'
    | 'credit-note-orphaned'
    | 'refund-matches-collected'
    | 'duplicate-invoice-number'
    | 'duplicate-credit-note-number'
    | 'counter-behind-ledger'
    | 'stock-negative'
    | 'stock-movements-chain'
    | 'backup-summary-mismatch';
  entity: string;
  message: string;
}

const n = (value: unknown) => Number(value ?? 0);

export function checkLedger(ledger: LedgerSnapshot): Violation[] {
  const violations: Violation[] = [];
  const add = (rule: Violation['rule'], entity: string, message: string) => violations.push({ rule, entity, message });

  const receipts = new Map<string, number>();
  for (const p of ledger.payments) {
    if (p.status !== 'completed') continue;
    const key = String(p.invoiceId);
    receipts.set(key, (receipts.get(key) ?? 0) + toPoisha(n(p.amount)));
  }
  const notesById = new Map(ledger.creditNotes.map((note) => [note.id, note]));
  const numbers = new Map<string, string>();

  for (const inv of ledger.invoices) {
    const label = String(inv.invoiceNumber || inv.id);
    const total = toPoisha(n(inv.total));
    const collected = typeof inv.amountPaid === 'number' ? toPoisha(inv.amountPaid) : inv.paid ? total : 0;
    const received = receipts.get(inv.id) ?? 0;

    if (received !== collected) {
      add('receipts-match-collected', label, `Receipts add up to ${received / 100} but the invoice shows ${collected / 100} collected.`);
    }
    if (collected > total) add('collected-within-total', label, `Collected ${collected / 100} is more than the total ${total / 100}.`);
    if (typeof inv.amountPaid === 'number' && Boolean(inv.paid) !== collected >= total) {
      add('paid-flag', label, `Paid flag is ${Boolean(inv.paid)} with ${collected / 100} of ${total / 100} collected.`);
    }
    const lines = Array.isArray(inv.items) ? (inv.items as Record<string, unknown>[]) : [];
    const subtotal = lines.reduce((sum, line) => sum + toPoisha(n(line.price)) * Math.trunc(n(line.quantity)), 0);
    if (subtotal !== toPoisha(n(inv.subtotal)) || toPoisha(n(inv.subtotal)) + toPoisha(n(inv.vat)) !== total) {
      add('totals-add-up', label, 'Lines, subtotal, VAT and total do not add up.');
    }
    if (inv.cancelled === true) {
      const note = notesById.get(String(inv.creditNoteId || ''));
      if (!note || note.invoiceId !== inv.id) add('cancelled-has-credit-note', label, 'Cancelled without a matching credit note.');
      else if (toPoisha(n(note.collected)) !== collected) {
        add('refund-matches-collected', label, `Credit note refunds ${n(note.collected)} but ${collected / 100} was collected.`);
      }
    }
    const prior = numbers.get(String(inv.invoiceNumber));
    if (prior) add('duplicate-invoice-number', label, `Number also used by invoice ${prior}.`);
    numbers.set(String(inv.invoiceNumber), inv.id);
  }

  // Every credit note belongs to an invoice that is still here and cancelled by
  // that note. After a rollback to pre-B-2 rules an old client could delete a
  // cancelled invoice that had no lines or receipts, orphaning its note.
  const invoicesById = new Map(ledger.invoices.map((inv) => [inv.id, inv]));
  for (const note of ledger.creditNotes) {
    const inv = invoicesById.get(String(note.invoiceId));
    if (!inv) add('credit-note-orphaned', String(note.number || note.id), `Invoice ${String(note.invoiceNumber || note.invoiceId)} is missing.`);
    else if (inv.cancelled !== true || (inv.creditNoteId !== undefined && inv.creditNoteId !== note.id)) {
      add('credit-note-orphaned', String(note.number || note.id), `Invoice ${String(inv.invoiceNumber || inv.id)} is not cancelled by this credit note.`);
    }
  }

  const cnNumbers = new Map<string, string>();
  for (const note of ledger.creditNotes) {
    const prior = cnNumbers.get(String(note.number));
    if (prior) add('duplicate-credit-note-number', String(note.number), `Number also used by credit note ${prior}.`);
    cnNumbers.set(String(note.number), note.id);
  }

  if (ledger.invoiceCounter !== undefined) {
    const highest = maxInvoiceSequence(ledger.invoices.map((inv) => String(inv.invoiceNumber || '')));
    if (ledger.invoiceCounter < highest) {
      add('counter-behind-ledger', 'counters/invoice', `Counter ${ledger.invoiceCounter} is behind the highest number ${highest}.`);
    }
  }
  if (ledger.creditNoteCounter !== undefined) {
    const highest = maxInvoiceSequence(ledger.creditNotes.map((note) => String(note.number || '')));
    if (ledger.creditNoteCounter < highest) {
      add('counter-behind-ledger', 'counters/creditNote', `Counter ${ledger.creditNoteCounter} is behind the highest number ${highest}.`);
    }
  }

  // Stock chain (C5): walk back from the item's lastMovementId through each
  // movement's `prev`. Each step must start where the one before it ended, the
  // first step must be an opening (or restore), and the head must end at the
  // shelf quantity. Items with no movement yet (never touched by the server)
  // are legacy and have no chain to check.
  const moves = new Map(ledger.stockMovements.map((move) => [move.id, move]));
  for (const item of ledger.items) {
    const label = String(item.sku || item.id);
    if (n(item.quantity) < 0) add('stock-negative', label, `Quantity is ${n(item.quantity)}.`);
    const headId = typeof item.lastMovementId === 'string' ? item.lastMovementId : '';
    if (!headId) continue;
    const head = moves.get(headId);
    if (!head || head.itemId !== item.id) {
      add('stock-movements-chain', label, `lastMovementId ${headId} is missing.`);
      continue;
    }
    if (n(head.to) !== n(item.quantity)) {
      add('stock-movements-chain', label, `Last movement ends at ${n(head.to)} but the shelf shows ${n(item.quantity)}.`);
    }
    if (n(head.seq) !== n(item.movementSeq)) {
      add('stock-movements-chain', label, `movementSeq ${n(item.movementSeq)} does not match the head movement's seq ${n(head.seq)}.`);
    }
    let current = head;
    const visited = new Set<string>([head.id]);
    while (current.prev) {
      const previous = moves.get(String(current.prev));
      if (!previous || previous.itemId !== item.id || visited.has(previous.id)) {
        add('stock-movements-chain', label, `Movement ${current.id} points at a missing or looping previous movement.`);
        break;
      }
      if (n(current.from) !== n(previous.to)) {
        add('stock-movements-chain', label, `Movement ${n(current.seq)} starts at ${n(current.from)} but the previous ended at ${n(previous.to)}.`);
      }
      visited.add(previous.id);
      current = previous;
    }
    if (!current.prev && current.kind !== 'opening' && current.kind !== 'restore') {
      add('stock-movements-chain', label, `The first movement is ${String(current.kind)}, not an opening.`);
    }
  }
  return violations;
}
