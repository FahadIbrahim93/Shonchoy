import type { CollectionSummary } from '../../services/paymentCollections.ts';
import type { CreditNote, Invoice, Payment, PaymentMethod } from '../../types.ts';

export type StockMovementKind = 'sale' | 'cancel' | 'adjust' | 'opening' | 'restore';

export type AuditAction =
  | 'sale'
  | 'payment'
  | 'cancel'
  | 'stock-adjust'
  | 'item-create'
  | 'item-archive'
  | 'customer-archive'
  | 'restore';

export type StockAdjustReason = 'count' | 'damage' | 'received' | 'opening';

export type SaleLineInput = {
  itemId: string;
  quantity: number;
};

export type SaleInput = {
  requestId: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  customerAddress?: string;
  items: SaleLineInput[];
  paid: boolean;
  paymentMethod?: PaymentMethod;
  transactionId?: string;
  expectedTotal?: number;
};

export type SaleResult = {
  invoiceId: string;
  invoiceNumber: string;
  replayed: boolean;
  total: number;
  paid: boolean;
};

export type PaymentInput = {
  invoiceId: string;
  method: PaymentMethod;
  transactionId: string;
  amount: number;
};

export type PaymentResult = {
  paymentId: string;
  invoiceId: string;
  replayed: boolean;
  amount: number;
  amountPaid: number;
  paid: boolean;
};

export type CancelInput = {
  invoiceId: string;
  requestId: string;
  reason?: string;
  refundMethod?: PaymentMethod;
};

export type CancelResult = {
  invoiceId: string;
  creditNoteId: string;
  creditNoteNumber: string;
  replayed: boolean;
};

export type AdjustStockInput =
  | {
      requestId: string;
      itemId: string;
      reason: 'count' | 'opening';
      expectedFrom: number;
      quantity: number;
    }
  | {
      requestId: string;
      itemId: string;
      reason: 'damage' | 'received';
      delta: number;
    };

export type AdjustStockResult = {
  itemId: string;
  from: number;
  to: number;
  replayed: boolean;
};

export type CreateItemInput = {
  requestId: string;
  name: string;
  sku: string;
  category?: string;
  quantity: number;
  price: number;
  lowStockThreshold?: number;
};

export type CreateItemResult = {
  itemId: string;
  replayed: boolean;
};

export type ArchiveInput = {
  requestId: string;
  id: string;
};

export type ArchiveResult = {
  id: string;
  replayed: boolean;
};

export type DayEndLedger = {
  invoices: Invoice[];
  payments: Payment[];
  creditNotes: CreditNote[];
};

export type AdminLedgerStore = {
  createSale(uid: string, input: SaleInput): Promise<SaleResult>;
  recordPayment(uid: string, input: PaymentInput): Promise<PaymentResult>;
  cancelInvoice(uid: string, input: CancelInput): Promise<CancelResult>;
  adjustStock(uid: string, input: AdjustStockInput): Promise<AdjustStockResult>;
  createItem(uid: string, input: CreateItemInput): Promise<CreateItemResult>;
  archiveItem(uid: string, input: ArchiveInput): Promise<ArchiveResult>;
  archiveCustomer(uid: string, input: ArchiveInput): Promise<ArchiveResult>;
  dayEnd(uid: string, day: string): Promise<DayEndLedger>;
  collections(uid: string): Promise<CollectionSummary>;
};
