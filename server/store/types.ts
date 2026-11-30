import type { Customer, InventoryItem, Invoice, Payment, PaymentMethod } from '../../types.ts';

export interface Page<T> {
  data: T[];
  nextCursor: string | null;
}

export interface ListQuery {
  limit?: number;
  cursor?: string | null;
}

export interface NewInvoiceLine {
  itemId: string;
  quantity: number;
}

export interface CreateInvoiceInput {
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  lines: NewInvoiceLine[];
  vatRate: number;
  notePayment?: { method: PaymentMethod; transactionId: string };
}

export interface RecordPaymentInput {
  invoiceId: string;
  method: PaymentMethod;
  transactionId: string;
  amountTaka: number;
}

export interface CreateItemInput {
  name: string;
  sku: string;
  category: string;
  quantity: number;
  price: number;
  lowStockThreshold?: number;
}

export interface UpdateItemInput {
  name?: string;
  category?: string;
  quantity?: number;
  price?: number;
  lowStockThreshold?: number;
}

export interface CreateCustomerInput {
  name: string;
  phone: string;
  currentAddress: string;
  addressNote?: string;
}

export interface UpdateCustomerInput {
  name?: string;
  phone?: string;
  currentAddress?: string;
  addressNote?: string;
}

export interface Store {
  listItems(query: ListQuery): Page<InventoryItem>;
  listCustomers(query: ListQuery): Page<Customer>;
  listInvoices(query: ListQuery): Page<Invoice>;
  listPayments(query: ListQuery): Page<Payment>;
  createItem(input: CreateItemInput): InventoryItem;
  updateItem(id: string, patch: UpdateItemInput): InventoryItem;
  deleteItem(id: string): void;
  createCustomer(input: CreateCustomerInput): Customer;
  updateCustomer(id: string, patch: UpdateCustomerInput): Customer;
  deleteCustomer(id: string): void;
  createInvoice(input: CreateInvoiceInput): Invoice;
  deleteInvoice(id: string): void;
  recordPayment(input: RecordPaymentInput): Payment;
  close(): void;
}
