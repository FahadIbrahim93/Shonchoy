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
  /** Archived by the server ledger; kept for its invoices and dues, never matched or shown as active. */
  archived?: boolean;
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
  /** Archived by the server ledger; it can't be sold and is hidden from the active list. */
  archived?: boolean;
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
  /** Set only by the server ledger's cancel route (a numbered credit note). A legacy invoice without it is not cancelled. */
  cancelled?: boolean;
  cancelledAt?: string;
  creditNoteId?: string;
  creditNoteNumber?: string;
  createdAt: string;
}

/** A numbered credit note (CN-1001...) written by the server ledger's cancel route. */
export interface CreditNote {
  id: string;
  number: string;
  invoiceId: string;
  invoiceNumber: string;
  /** The cancelled invoice's total (taka). */
  total: number;
  /** Money that had been collected and is refunded (taka). */
  collected: number;
  refundMethod: PaymentMethod | '';
  customerName?: string;
  customerId?: string;
  reason?: string;
  /** The cancelled invoice's lines, subtotal and VAT, as the server stored them (carried by the export). */
  lines?: InvoiceLineItem[];
  subtotal?: number;
  vat?: number;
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
  linkedSpreadsheetId: string;
  driveFolderId: string;
  createdAt: string;
  updatedAt: string;
}
