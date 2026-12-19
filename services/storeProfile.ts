import type {
  BrandAccent,
  BusinessType,
  Customer,
  CustomerAddressEntry,
  InvoiceTemplateStyle,
  UserBusinessProfile,
} from '../types';
import { toIsoString } from './ledgerRecords.ts';
import { DEFAULT_VAT_RATE } from '../domain/invoiceMath.ts';

export function customerFromRecord(
  id: string,
  data: Record<string, unknown>
): Customer {
  const history: CustomerAddressEntry[] = Array.isArray(data.addressHistory)
    ? data.addressHistory.map((h: Record<string, unknown>) => ({
        address: String(h.address || ''),
        recordedAt: toIsoString(h.recordedAt),
        note: h.note ? String(h.note) : undefined,
      }))
    : [];
  return {
    id,
    name: String(data.name || ''),
    phone: String(data.phone || ''),
    email:
      typeof data.email === 'string' && data.email.trim()
        ? data.email.trim()
        : undefined,
    currentAddress: String(data.currentAddress || ''),
    addressHistory: history,
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

export function safeInt(val: number, min: number, max: number): number {
  const n = Math.trunc(Number(val));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function safeMoney(val: number): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0.01;
  return Math.round(n * 100) / 100;
}

const VALID_BUSINESS_TYPES: readonly BusinessType[] = [
  'Retail',
  'Wholesale',
  'Grocery',
  'Distributor',
  'Services',
  'Other',
];

export function normalizeBusinessType(value: unknown): BusinessType {
  return VALID_BUSINESS_TYPES.includes(value as BusinessType)
    ? (value as BusinessType)
    : 'Retail';
}

export function sanitizeInvoicePrefix(value: unknown): string {
  const cleaned = String(value || '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 24);
  return cleaned || 'INV-2026';
}

export function safeVatRate(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 5;
  return Math.round(Math.min(100, Math.max(0, num)) * 100) / 100;
}

const VALID_ACCENTS: readonly BrandAccent[] = [
  'emerald',
  'blue',
  'indigo',
  'slate',
  'amber',
];

const VALID_TEMPLATES: readonly InvoiceTemplateStyle[] = [
  'classic',
  'compact',
  'detailed',
];

export function normalizeBrandAccent(value: unknown): BrandAccent {
  return VALID_ACCENTS.includes(value as BrandAccent)
    ? (value as BrandAccent)
    : 'emerald';
}

export function normalizeInvoiceTemplate(value: unknown): InvoiceTemplateStyle {
  return VALID_TEMPLATES.includes(value as InvoiceTemplateStyle)
    ? (value as InvoiceTemplateStyle)
    : 'classic';
}

export function sanitizeTaxLabel(value: unknown): string {
  const cleaned = String(value || '').trim().slice(0, 24);
  return cleaned || 'VAT';
}

export function sanitizeGoogleResourceId(value: unknown): string {
  const cleaned = String(value || '').trim().slice(0, 128);
  return /^[a-zA-Z0-9_-]+$/.test(cleaned) ? cleaned : '';
}

export function normalizeCustomerEmail(value: unknown, strict = false): string {
  const cleaned = String(value || '').trim().slice(0, 254);
  if (!cleaned) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
    if (strict) {
      throw new Error('Enter a valid customer email address.');
    }
    return '';
  }
  return cleaned;
}

export function defaultUserProfileFields(userEmail: string) {
  return {
    onboardingCompleted: false,
    businessName: '',
    businessType: 'Retail' as BusinessType,
    businessPhone: '',
    businessEmail: userEmail.slice(0, 254),
    businessAddress: '',
    binOrTin: '',
    invoicePrefix: 'INV-2026',
    defaultVatRate: DEFAULT_VAT_RATE,
    bkashNumber: '',
    nagadNumber: '',
    invoiceFooterNote: 'Thank you for your business!',
    brandAccent: 'emerald' as BrandAccent,
    taxLabel: 'VAT',
    paymentTermsDays: 7,
    invoiceTemplateStyle: 'classic' as InvoiceTemplateStyle,
    showCustomerAddressOnInvoice: true,
    workspaceScreensEnabled: false,
    linkedSpreadsheetId: '',
    driveFolderId: '',
  };
}

export function mapUserProfileDoc(
  uid: string,
  data: Record<string, unknown>
): UserBusinessProfile {
  const email = String(data.email || '');
  const defaults = defaultUserProfileFields(email);
  return {
    uid,
    email,
    displayName: String(data.displayName || 'Store Owner'),
    role: 'owner',
    onboardingCompleted: Boolean(data.onboardingCompleted),
    businessName: String(data.businessName ?? defaults.businessName),
    businessType: normalizeBusinessType(data.businessType),
    businessPhone: String(data.businessPhone ?? defaults.businessPhone),
    businessEmail: String(data.businessEmail ?? defaults.businessEmail),
    businessAddress: String(data.businessAddress ?? defaults.businessAddress),
    binOrTin: String(data.binOrTin ?? defaults.binOrTin),
    invoicePrefix: sanitizeInvoicePrefix(data.invoicePrefix ?? defaults.invoicePrefix),
    defaultVatRate:
      data.defaultVatRate !== undefined
        ? safeVatRate(data.defaultVatRate)
        : defaults.defaultVatRate,
    bkashNumber: String(data.bkashNumber ?? defaults.bkashNumber),
    nagadNumber: String(data.nagadNumber ?? defaults.nagadNumber),
    invoiceFooterNote: String(data.invoiceFooterNote ?? defaults.invoiceFooterNote),
    brandAccent: normalizeBrandAccent(data.brandAccent),
    taxLabel: sanitizeTaxLabel(data.taxLabel ?? defaults.taxLabel),
    paymentTermsDays:
      data.paymentTermsDays !== undefined
        ? safeInt(Number(data.paymentTermsDays), 0, 365)
        : defaults.paymentTermsDays,
    invoiceTemplateStyle: normalizeInvoiceTemplate(data.invoiceTemplateStyle),
    showCustomerAddressOnInvoice:
      typeof data.showCustomerAddressOnInvoice === 'boolean'
        ? data.showCustomerAddressOnInvoice
        : defaults.showCustomerAddressOnInvoice,
    // Strict true only — missing / legacy profiles stay launch-default-off.
    workspaceScreensEnabled: data.workspaceScreensEnabled === true,
    linkedSpreadsheetId: sanitizeGoogleResourceId(data.linkedSpreadsheetId),
    driveFolderId: sanitizeGoogleResourceId(data.driveFolderId),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}
