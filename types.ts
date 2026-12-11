export type Locale = 'en' | 'bn';

export type ActiveView =
  | 'overview'
  | 'invoices'
  | 'customers'
  | 'inventory'
  | 'payments'
  | 'analytics'
  | 'workspace'
  | 'account';

export type PaymentMethod = 'bkash' | 'nagad' | 'cash';

export type PaymentStatus = 'completed' | 'pending' | 'failed';

export type BrandAccent = 'emerald' | 'blue' | 'indigo' | 'slate' | 'amber';

export type InvoiceTemplateStyle = 'classic' | 'compact' | 'detailed';

export interface CustomerAddressEntry {
  address: string;
  recordedAt: string;
  note?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email?: string;
  currentAddress: string;
  addressHistory: CustomerAddressEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  sku: string;
  category: string;
  quantity: number;
  price: number;
  lowStockThreshold: number;
  updatedAt: string;
}

export interface InvoiceLineItem {
  itemId: string;
  name: string;
  sku: string;
  quantity: number;
  price: number;
}

export interface Invoice {
  amountPaid?: number;
  id: string;
  invoiceNumber: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  customerAddress?: string;
  items: InvoiceLineItem[];
  subtotal: number;
  vatRate: number;
  vat: number;
  total: number;
  paid: boolean;
  paymentMethod?: PaymentMethod;
  cancelled?: boolean;
  cancelledAt?: string;
  creditNoteNumber?: string;
  createdAt: string;
}

export interface Payment {
  /** Stored status or method is missing or unsupported; never count as collected. */
  needsReview?: true;
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  method: PaymentMethod;
  transactionId: string;
  amount: number;
  status: PaymentStatus;
  createdAt: string;
}

/** Numbered credit note issued when an invoice is cancelled (server-owned). */
export interface CreditNote {
  id: string;
  number: string;
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  total: number;
  collected: number;
  /** Immutable line snapshot from the cancelled invoice. */
  lines?: InvoiceLineItem[];
  refundMethod?: PaymentMethod | null;
  reason?: string;
  createdAt: string;
}

export interface ForecastPoint {
  date: string;
  label: string;
  actualRevenue: number | null;
  forecastRevenue: number | null;
}

export interface ShonchoySummary {
  totalRevenue: number;
  unpaidAmount: number;
  unpaidCount: number;
  inventoryValue: number;
  totalItems: number;
  lowStockCount: number;
  paidInvoicesCount: number;
  totalInvoicesCount: number;
}

export type BusinessType =
  | 'Retail'
  | 'Wholesale'
  | 'Grocery'
  | 'Distributor'
  | 'Services'
  | 'Other';

export interface UserBusinessProfile {
  uid: string;
  email: string;
  displayName: string;
  role: 'owner';
  onboardingCompleted: boolean;
  businessName: string;
  businessType: BusinessType;
  businessPhone: string;
  businessEmail: string;
  businessAddress: string;
  binOrTin: string;
  invoicePrefix: string;
  defaultVatRate: number;
  bkashNumber: string;
  nagadNumber: string;
  invoiceFooterNote: string;
  brandAccent: BrandAccent;
  taxLabel: string;
  paymentTermsDays: number;
  invoiceTemplateStyle: InvoiceTemplateStyle;
  showCustomerAddressOnInvoice: boolean;
  /** Launch opt-in for Workspace hub + consent surfaces. Default false (E3). */
  workspaceScreensEnabled: boolean;
  linkedSpreadsheetId: string;
  driveFolderId: string;
  createdAt: string;
  updatedAt: string;
}
