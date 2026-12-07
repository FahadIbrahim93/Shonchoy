import type { CreditNote, Customer, InventoryItem, Invoice, Payment, UserBusinessProfile } from '../types';

// The owner's JSON backup (ledger PR B-2). Version 2 carries credit notes,
// cancelled and archived flags and the credit-note counter, so a restore can
// rebuild the books exactly. Version 1 files (no schemaVersion) still restore.

export const BACKUP_SCHEMA_VERSION = 2;

export interface BackupInput {
  profile: UserBusinessProfile | null;
  items: InventoryItem[];
  customers: Customer[];
  invoices: Invoice[];
  payments: Payment[];
  creditNotes: CreditNote[];
  counters?: { invoice?: number; creditNote?: number };
  exportedAt?: string;
}

const noteSequence = (number: string) => {
  const match = /(\d+)$/.exec(number);
  const sequence = match ? Number(match[1]) - 1000 : 0;
  return Number.isFinite(sequence) && sequence > 0 ? sequence : 0;
};

export function buildBackupExport(input: BackupInput) {
  const creditNoteCounter = Math.max(
    input.counters?.creditNote ?? 0,
    input.creditNotes.reduce((max, note) => Math.max(max, noteSequence(note.number)), 0)
  );
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: input.exportedAt ?? new Date().toISOString(),
    businessProfile: input.profile,
    summary: {
      itemsCount: input.items.length,
      customersCount: input.customers.length,
      invoicesCount: input.invoices.length,
      paymentsCount: input.payments.length,
      creditNotesCount: input.creditNotes.length,
      cancelledInvoicesCount: input.invoices.filter((inv) => inv.cancelled).length,
      archivedItemsCount: input.items.filter((it) => it.archived).length,
      archivedCustomersCount: input.customers.filter((c) => c.archived).length,
    },
    counters: {
      ...(input.counters?.invoice !== undefined ? { invoice: input.counters.invoice } : {}),
      creditNote: creditNoteCounter,
    },
    items: input.items,
    customers: input.customers,
    invoices: input.invoices,
    payments: input.payments,
    creditNotes: input.creditNotes,
  };
}
