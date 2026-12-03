import { updateProfile, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  BrandAccent,
  BusinessType,
  Customer,
  CustomerAddressEntry,
  InventoryItem,
  Invoice,
  InvoiceLineItem,
  InvoiceTemplateStyle,
  Payment,
  PaymentMethod,
  UserBusinessProfile,
} from '../types';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function toIsoString(value: unknown, fallbackIso?: string): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    return value;
  }
  return fallbackIso || new Date().toISOString();
}

function sortByIsoDesc<T>(rows: T[], pickIso: (row: T) => string): T[] {
  return [...rows].sort((a, b) => pickIso(b).localeCompare(pickIso(a)));
}

function nextInvoiceSequence(invoices: Invoice[]): number {
  let maxSeq = 1000 + invoices.length;
  for (const inv of invoices) {
    const match = /(\d+)$/.exec(inv.invoiceNumber);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }
  return maxSeq + 1;
}

function safeInt(val: number, min: number, max: number): number {
  const n = Math.trunc(Number(val));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function safeMoney(val: number): number {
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

function normalizeBusinessType(value: unknown): BusinessType {
  return VALID_BUSINESS_TYPES.includes(value as BusinessType)
    ? (value as BusinessType)
    : 'Retail';
}

function sanitizeInvoicePrefix(value: unknown): string {
  const cleaned = String(value || '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 24);
  return cleaned || 'INV-2026';
}

function safeVatRate(value: unknown): number {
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

function normalizeBrandAccent(value: unknown): BrandAccent {
  return VALID_ACCENTS.includes(value as BrandAccent)
    ? (value as BrandAccent)
    : 'emerald';
}

function normalizeInvoiceTemplate(value: unknown): InvoiceTemplateStyle {
  return VALID_TEMPLATES.includes(value as InvoiceTemplateStyle)
    ? (value as InvoiceTemplateStyle)
    : 'classic';
}

function sanitizeTaxLabel(value: unknown): string {
  const cleaned = String(value || '').trim().slice(0, 24);
  return cleaned || 'VAT';
}

function sanitizeGoogleResourceId(value: unknown): string {
  const cleaned = String(value || '').trim().slice(0, 128);
  return /^[a-zA-Z0-9_-]+$/.test(cleaned) ? cleaned : '';
}

function normalizeCustomerEmail(value: unknown, strict = false): string {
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

function defaultUserProfileFields(userEmail: string) {
  return {
    onboardingCompleted: false,
    businessName: '',
    businessType: 'Retail' as BusinessType,
    businessPhone: '',
    businessEmail: userEmail.slice(0, 254),
    businessAddress: '',
    binOrTin: '',
    invoicePrefix: 'INV-2026',
    defaultVatRate: 5,
    bkashNumber: '',
    nagadNumber: '',
    invoiceFooterNote: 'Thank you for your business!',
    brandAccent: 'emerald' as BrandAccent,
    taxLabel: 'VAT',
    paymentTermsDays: 7,
    invoiceTemplateStyle: 'classic' as InvoiceTemplateStyle,
    showCustomerAddressOnInvoice: true,
    linkedSpreadsheetId: '',
    driveFolderId: '',
  };
}

function mapUserProfileDoc(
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
    linkedSpreadsheetId: sanitizeGoogleResourceId(data.linkedSpreadsheetId),
    driveFolderId: sanitizeGoogleResourceId(data.driveFolderId),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

export async function ensureUserProfileAndSeed(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const email = (user.email || 'owner@shonchoy.local').slice(0, 254);
  const authDisplayName = (user.displayName || 'Store Owner').slice(0, 160);
  const defaults = defaultUserProfileFields(email);

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (existingSnap.exists()) {
    const raw = existingSnap.data() as Record<string, unknown>;
    const existingDisplayName =
      typeof raw.displayName === 'string' && raw.displayName.trim()
        ? raw.displayName.trim().slice(0, 160)
        : authDisplayName;

    const normalizedFields = {
      email,
      displayName: existingDisplayName,
      onboardingCompleted:
        typeof raw.onboardingCompleted === 'boolean'
          ? raw.onboardingCompleted
          : defaults.onboardingCompleted,
      businessName:
        typeof raw.businessName === 'string'
          ? raw.businessName.slice(0, 160)
          : defaults.businessName,
      businessType: normalizeBusinessType(raw.businessType),
      businessPhone:
        typeof raw.businessPhone === 'string'
          ? raw.businessPhone.slice(0, 40)
          : defaults.businessPhone,
      businessEmail:
        typeof raw.businessEmail === 'string'
          ? raw.businessEmail.slice(0, 254)
          : defaults.businessEmail,
      businessAddress:
        typeof raw.businessAddress === 'string'
          ? raw.businessAddress.slice(0, 300)
          : defaults.businessAddress,
      binOrTin:
        typeof raw.binOrTin === 'string'
          ? raw.binOrTin.slice(0, 64)
          : defaults.binOrTin,
      invoicePrefix: sanitizeInvoicePrefix(raw.invoicePrefix),
      defaultVatRate:
        raw.defaultVatRate !== undefined
          ? safeVatRate(raw.defaultVatRate)
          : defaults.defaultVatRate,
      bkashNumber:
        typeof raw.bkashNumber === 'string'
          ? raw.bkashNumber.slice(0, 40)
          : defaults.bkashNumber,
      nagadNumber:
        typeof raw.nagadNumber === 'string'
          ? raw.nagadNumber.slice(0, 40)
          : defaults.nagadNumber,
      invoiceFooterNote:
        typeof raw.invoiceFooterNote === 'string'
          ? raw.invoiceFooterNote.slice(0, 300)
          : defaults.invoiceFooterNote,
      brandAccent: normalizeBrandAccent(raw.brandAccent),
      taxLabel: sanitizeTaxLabel(raw.taxLabel),
      paymentTermsDays:
        raw.paymentTermsDays !== undefined
          ? safeInt(Number(raw.paymentTermsDays), 0, 365)
          : defaults.paymentTermsDays,
      invoiceTemplateStyle: normalizeInvoiceTemplate(raw.invoiceTemplateStyle),
      showCustomerAddressOnInvoice:
        typeof raw.showCustomerAddressOnInvoice === 'boolean'
          ? raw.showCustomerAddressOnInvoice
          : defaults.showCustomerAddressOnInvoice,
      linkedSpreadsheetId: sanitizeGoogleResourceId(raw.linkedSpreadsheetId),
      driveFolderId: sanitizeGoogleResourceId(raw.driveFolderId),
    };

    const needsSync =
      Object.entries(normalizedFields).some(([k, v]) => raw[k] !== v) ||
      !raw.createdAt ||
      !raw.updatedAt;

    if (!needsSync) {
      return;
    }

    try {
      await updateDoc(userRef, {
        ...normalizedFields,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
    return;
  }

  const nowIso = new Date().toISOString();
  const day = 86_400_000;
  const isoOffset = (daysAgo: number) =>
    new Date(Date.now() - daysAgo * day).toISOString();

  const itemIds = [
    makeId('itm'),
    makeId('itm'),
    makeId('itm'),
    makeId('itm'),
    makeId('itm'),
    makeId('itm'),
  ];
  const custIds = [
    makeId('cust'),
    makeId('cust'),
    makeId('cust'),
    makeId('cust'),
    makeId('cust'),
  ];
  const invIds = [
    makeId('inv'),
    makeId('inv'),
    makeId('inv'),
    makeId('inv'),
    makeId('inv'),
  ];

  const batch = writeBatch(db);

  batch.set(userRef, {
    uid: user.uid,
    email,
    displayName: authDisplayName,
    role: 'owner',
    ...defaults,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const seedItems = [
    {
      id: itemIds[0],
      name: 'Miniket Premium Rice (50kg)',
      sku: 'SHN-RICE-050',
      category: 'Staples',
      quantity: 42,
      price: 3450,
      lowStockThreshold: 12,
    },
    {
      id: itemIds[1],
      name: 'Soybean Cooking Oil (5L)',
      sku: 'SHN-OIL-005',
      category: 'Cooking Essentials',
      quantity: 8,
      price: 880,
      lowStockThreshold: 15,
    },
    {
      id: itemIds[2],
      name: 'Sylhet Loose Leaf Tea (1kg)',
      sku: 'SHN-TEA-001',
      category: 'Beverages',
      quantity: 64,
      price: 520,
      lowStockThreshold: 10,
    },
    {
      id: itemIds[3],
      name: 'Deshi Red Lentils (25kg)',
      sku: 'SHN-DAL-025',
      category: 'Staples',
      quantity: 6,
      price: 3100,
      lowStockThreshold: 10,
    },
    {
      id: itemIds[4],
      name: 'Pure Mustard Oil (1L)',
      sku: 'SHN-OIL-001',
      category: 'Cooking Essentials',
      quantity: 35,
      price: 320,
      lowStockThreshold: 12,
    },
    {
      id: itemIds[5],
      name: 'Thermal POS Receipt Rolls (20pk)',
      sku: 'SHN-SUP-020',
      category: 'Store Supplies',
      quantity: 19,
      price: 750,
      lowStockThreshold: 8,
    },
  ];

  for (const item of seedItems) {
    batch.set(doc(db, 'items', item.id), {
      ownerId: user.uid,
      name: item.name,
      sku: item.sku,
      category: item.category,
      quantity: item.quantity,
      price: item.price,
      lowStockThreshold: item.lowStockThreshold,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const seedCustomers = [
    {
      id: custIds[0],
      name: 'Rahman General Store',
      phone: '+880 1711-482910',
      currentAddress: 'House 14, Road 7, Banani Bazar, Dhaka 1213',
      addressHistory: [
        {
          address: 'Shop 9, Gulshan-1 DCC Market, Dhaka 1212',
          recordedAt: isoOffset(90),
          note: 'Original shop location',
        },
        {
          address: 'House 14, Road 7, Banani Bazar, Dhaka 1213',
          recordedAt: isoOffset(18),
          note: 'Expanded main warehouse',
        },
      ],
    },
    {
      id: custIds[1],
      name: 'Nadia Traders, Mirpur',
      phone: '+880 1819-304112',
      currentAddress: 'Plot 22, Section 10, Mirpur, Dhaka 1216',
      addressHistory: [
        {
          address: 'Plot 22, Section 10, Mirpur, Dhaka 1216',
          recordedAt: isoOffset(60),
          note: 'Primary storefront',
        },
      ],
    },
    {
      id: custIds[2],
      name: 'Green Mart Dhanmondi',
      phone: '+880 1912-774520',
      currentAddress: 'House 48, Satmasjid Road, Dhanmondi, Dhaka 1209',
      addressHistory: [
        {
          address: 'Road 27, Dhanmondi, Dhaka 1209',
          recordedAt: isoOffset(120),
          note: 'Initial branch',
        },
        {
          address: 'House 48, Satmasjid Road, Dhanmondi, Dhaka 1209',
          recordedAt: isoOffset(25),
          note: 'Relocated showroom',
        },
      ],
    },
    {
      id: custIds[3],
      name: 'Bismillah Super Shop',
      phone: '+880 1670-991244',
      currentAddress: '108 Elephant Road, New Market, Dhaka 1205',
      addressHistory: [
        {
          address: '108 Elephant Road, New Market, Dhaka 1205',
          recordedAt: isoOffset(45),
          note: 'Primary delivery address',
        },
      ],
    },
    {
      id: custIds[4],
      name: 'Uttara Fresh Corner',
      phone: '+880 1755-612098',
      currentAddress: 'Sector 7, Lake Drive Road, Uttara, Dhaka 1230',
      addressHistory: [
        {
          address: 'Sector 7, Lake Drive Road, Uttara, Dhaka 1230',
          recordedAt: isoOffset(30),
          note: 'Primary storefront',
        },
      ],
    },
  ];

  for (const cust of seedCustomers) {
    batch.set(doc(db, 'customers', cust.id), {
      ownerId: user.uid,
      name: cust.name,
      phone: cust.phone,
      currentAddress: cust.currentAddress,
      addressHistory: cust.addressHistory,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const seedInvoices = [
    {
      id: invIds[0],
      invoiceNumber: 'INV-2026-1001',
      customerId: custIds[0],
      customerName: seedCustomers[0].name,
      customerPhone: seedCustomers[0].phone,
      customerAddress: seedCustomers[0].currentAddress,
      items: [
        { itemId: itemIds[0], name: seedItems[0].name, sku: seedItems[0].sku, quantity: 5, price: 3450 },
        { itemId: itemIds[1], name: seedItems[1].name, sku: seedItems[1].sku, quantity: 10, price: 880 },
      ],
      subtotal: 26050,
      vatRate: 5,
      vat: 1302.5,
      total: 27352.5,
      paid: true,
      paymentMethod: 'bkash' as const,
      txnId: 'BKS9F28K41M',
    },
    {
      id: invIds[1],
      invoiceNumber: 'INV-2026-1002',
      customerId: custIds[1],
      customerName: seedCustomers[1].name,
      customerPhone: seedCustomers[1].phone,
      customerAddress: seedCustomers[1].currentAddress,
      items: [
        { itemId: itemIds[2], name: seedItems[2].name, sku: seedItems[2].sku, quantity: 14, price: 520 },
        { itemId: itemIds[4], name: seedItems[4].name, sku: seedItems[4].sku, quantity: 12, price: 320 },
      ],
      subtotal: 11120,
      vatRate: 5,
      vat: 556,
      total: 11676,
      paid: true,
      paymentMethod: 'nagad' as const,
      txnId: 'NGD44109822',
    },
    {
      id: invIds[2],
      invoiceNumber: 'INV-2026-1003',
      customerId: custIds[2],
      customerName: seedCustomers[2].name,
      customerPhone: seedCustomers[2].phone,
      customerAddress: seedCustomers[2].currentAddress,
      items: [
        { itemId: itemIds[3], name: seedItems[3].name, sku: seedItems[3].sku, quantity: 6, price: 3100 },
        { itemId: itemIds[5], name: seedItems[5].name, sku: seedItems[5].sku, quantity: 4, price: 750 },
      ],
      subtotal: 21600,
      vatRate: 5,
      vat: 1080,
      total: 22680,
      paid: false,
      paymentMethod: '' as const,
    },
    {
      id: invIds[3],
      invoiceNumber: 'INV-2026-1004',
      customerId: custIds[3],
      customerName: seedCustomers[3].name,
      customerPhone: seedCustomers[3].phone,
      customerAddress: seedCustomers[3].currentAddress,
      items: [
        { itemId: itemIds[0], name: seedItems[0].name, sku: seedItems[0].sku, quantity: 4, price: 3450 },
        { itemId: itemIds[2], name: seedItems[2].name, sku: seedItems[2].sku, quantity: 8, price: 520 },
      ],
      subtotal: 17960,
      vatRate: 5,
      vat: 898,
      total: 18858,
      paid: true,
      paymentMethod: 'cash' as const,
      txnId: 'CSH-20261115-01',
    },
    {
      id: invIds[4],
      invoiceNumber: 'INV-2026-1005',
      customerId: custIds[4],
      customerName: seedCustomers[4].name,
      customerPhone: seedCustomers[4].phone,
      customerAddress: seedCustomers[4].currentAddress,
      items: [
        { itemId: itemIds[1], name: seedItems[1].name, sku: seedItems[1].sku, quantity: 6, price: 880 },
        { itemId: itemIds[4], name: seedItems[4].name, sku: seedItems[4].sku, quantity: 10, price: 320 },
      ],
      subtotal: 8480,
      vatRate: 5,
      vat: 424,
      total: 8904,
      paid: false,
      paymentMethod: '' as const,
    },
  ];

  for (const inv of seedInvoices) {
    batch.set(doc(db, 'invoices', inv.id), {
      ownerId: user.uid,
      invoiceNumber: inv.invoiceNumber,
      customerId: inv.customerId,
      customerName: inv.customerName,
      customerPhone: inv.customerPhone,
      customerAddress: inv.customerAddress,
      items: inv.items,
      subtotal: inv.subtotal,
      vatRate: inv.vatRate,
      vat: inv.vat,
      total: inv.total,
      paid: inv.paid,
      paymentMethod: inv.paymentMethod,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (inv.paid && inv.paymentMethod && inv.txnId) {
      batch.set(doc(db, 'payments', makeId('pay')), {
        ownerId: user.uid,
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        customerName: inv.customerName,
        method: inv.paymentMethod,
        transactionId: inv.txnId,
        amount: inv.total,
        status: 'completed',
        createdAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid} (seed batch ${nowIso})`);
  }
}

export function subscribeOwnerStore(
  uid: string,
  callbacks: {
    onProfile: (profile: UserBusinessProfile) => void;
    onItems: (items: InventoryItem[]) => void;
    onCustomers: (customers: Customer[]) => void;
    onInvoices: (invoices: Invoice[]) => void;
    onPayments: (payments: Payment[]) => void;
    onError: (error: Error) => void;
  }
): Unsubscribe {
  const emitError = (error: unknown, path: string) => {
    try {
      handleFirestoreError(error, OperationType.LIST, path);
    } catch (wrapped) {
      callbacks.onError(
        wrapped instanceof Error ? wrapped : new Error(String(wrapped))
      );
    }
  };

  const unsubProfile = onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (snap.exists()) {
        callbacks.onProfile(
          mapUserProfileDoc(uid, snap.data() as Record<string, unknown>)
        );
      }
    },
    (error) => emitError(error, `users/${uid}`)
  );

  const unsubItems = onSnapshot(
    query(collection(db, 'items'), where('ownerId', '==', uid)),
    (snap) => {
      const list: InventoryItem[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || ''),
          sku: String(data.sku || ''),
          category: String(data.category || 'General'),
          quantity: Number(data.quantity || 0),
          price: Number(data.price || 0),
          lowStockThreshold: Number(data.lowStockThreshold || 10),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
      callbacks.onItems(sortByIsoDesc(list, (it) => it.updatedAt));
    },
    (error) => emitError(error, 'items')
  );

  const unsubCustomers = onSnapshot(
    query(collection(db, 'customers'), where('ownerId', '==', uid)),
    (snap) => {
      const list: Customer[] = snap.docs.map((d) => {
        const data = d.data();
        const history: CustomerAddressEntry[] = Array.isArray(data.addressHistory)
          ? data.addressHistory.map((h: Record<string, unknown>) => ({
              address: String(h.address || ''),
              recordedAt: toIsoString(h.recordedAt),
              note: h.note ? String(h.note) : undefined,
            }))
          : [];
        return {
          id: d.id,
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
      });
      callbacks.onCustomers(sortByIsoDesc(list, (c) => c.updatedAt));
    },
    (error) => emitError(error, 'customers')
  );

  const unsubInvoices = onSnapshot(
    query(collection(db, 'invoices'), where('ownerId', '==', uid)),
    (snap) => {
      const list: Invoice[] = snap.docs.map((d) => {
        const data = d.data();
        const method = String(data.paymentMethod || '');
        return {
          id: d.id,
          invoiceNumber: String(data.invoiceNumber || ''),
          customerId: data.customerId ? String(data.customerId) : undefined,
          customerName: String(data.customerName || ''),
          customerPhone: data.customerPhone ? String(data.customerPhone) : undefined,
          customerAddress: data.customerAddress ? String(data.customerAddress) : undefined,
          items: Array.isArray(data.items)
            ? data.items.map((l: Record<string, unknown>) => ({
                itemId: String(l.itemId || ''),
                name: String(l.name || ''),
                sku: String(l.sku || ''),
                quantity: Number(l.quantity || 0),
                price: Number(l.price || 0),
              }))
            : [],
          subtotal: Number(data.subtotal || 0),
          vatRate: Number(data.vatRate || 0),
          vat: Number(data.vat || 0),
          total: Number(data.total || 0),
          paid: Boolean(data.paid),
          amountPaid: data.amountPaid,
          paymentMethod:
            method === 'bkash' || method === 'nagad' || method === 'cash'
              ? method
              : undefined,
          createdAt: toIsoString(data.createdAt),
        };
      });
      callbacks.onInvoices(sortByIsoDesc(list, (inv) => inv.createdAt));
    },
    (error) => emitError(error, 'invoices')
  );

  const unsubPayments = onSnapshot(
    query(collection(db, 'payments'), where('ownerId', '==', uid)),
    (snap) => {
      const list: Payment[] = snap.docs.map((d) => {
        const data = d.data();
        const method = String(data.method || 'cash');
        const status = String(data.status || 'completed');
        return {
          id: d.id,
          invoiceId: String(data.invoiceId || ''),
          invoiceNumber: String(data.invoiceNumber || ''),
          customerName: String(data.customerName || ''),
          method:
            method === 'bkash' || method === 'nagad' || method === 'cash'
              ? method
              : 'cash',
          transactionId: String(data.transactionId || ''),
          amount: Number(data.amount || 0),
          status:
            status === 'completed' || status === 'pending' || status === 'failed'
              ? status
              : 'completed',
          createdAt: toIsoString(data.createdAt),
        };
      });
      callbacks.onPayments(sortByIsoDesc(list, (p) => p.createdAt));
    },
    (error) => emitError(error, 'payments')
  );

  return () => {
    unsubProfile();
    unsubItems();
    unsubCustomers();
    unsubInvoices();
    unsubPayments();
  };
}

export async function updateUserBusinessProfile(
  uid: string,
  updates: Partial<
    Omit<UserBusinessProfile, 'uid' | 'email' | 'role' | 'createdAt' | 'updatedAt'>
  >
): Promise<void> {
  const path = `users/${uid}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.displayName !== undefined) {
    payload.displayName = updates.displayName.trim().slice(0, 160) || 'Store Owner';
  }
  if (updates.onboardingCompleted !== undefined) {
    payload.onboardingCompleted = Boolean(updates.onboardingCompleted);
  }
  if (updates.businessName !== undefined) {
    payload.businessName = updates.businessName.trim().slice(0, 160);
  }
  if (updates.businessType !== undefined) {
    payload.businessType = normalizeBusinessType(updates.businessType);
  }
  if (updates.businessPhone !== undefined) {
    payload.businessPhone = updates.businessPhone.trim().slice(0, 40);
  }
  if (updates.businessEmail !== undefined) {
    payload.businessEmail = updates.businessEmail.trim().slice(0, 254);
  }
  if (updates.businessAddress !== undefined) {
    payload.businessAddress = updates.businessAddress.trim().slice(0, 300);
  }
  if (updates.binOrTin !== undefined) {
    payload.binOrTin = updates.binOrTin.trim().slice(0, 64);
  }
  if (updates.invoicePrefix !== undefined) {
    payload.invoicePrefix = sanitizeInvoicePrefix(updates.invoicePrefix);
  }
  if (updates.defaultVatRate !== undefined) {
    payload.defaultVatRate = safeVatRate(updates.defaultVatRate);
  }
  if (updates.bkashNumber !== undefined) {
    payload.bkashNumber = updates.bkashNumber.trim().slice(0, 40);
  }
  if (updates.nagadNumber !== undefined) {
    payload.nagadNumber = updates.nagadNumber.trim().slice(0, 40);
  }
  if (updates.invoiceFooterNote !== undefined) {
    payload.invoiceFooterNote = updates.invoiceFooterNote.trim().slice(0, 300);
  }
  if (updates.brandAccent !== undefined) {
    payload.brandAccent = normalizeBrandAccent(updates.brandAccent);
  }
  if (updates.taxLabel !== undefined) {
    payload.taxLabel = sanitizeTaxLabel(updates.taxLabel);
  }
  if (updates.paymentTermsDays !== undefined) {
    payload.paymentTermsDays = safeInt(updates.paymentTermsDays, 0, 365);
  }
  if (updates.invoiceTemplateStyle !== undefined) {
    payload.invoiceTemplateStyle = normalizeInvoiceTemplate(
      updates.invoiceTemplateStyle
    );
  }
  if (updates.showCustomerAddressOnInvoice !== undefined) {
    payload.showCustomerAddressOnInvoice = Boolean(
      updates.showCustomerAddressOnInvoice
    );
  }
  if (updates.linkedSpreadsheetId !== undefined) {
    payload.linkedSpreadsheetId = sanitizeGoogleResourceId(
      updates.linkedSpreadsheetId
    );
  }
  if (updates.driveFolderId !== undefined) {
    payload.driveFolderId = sanitizeGoogleResourceId(updates.driveFolderId);
  }

  try {
    await updateDoc(doc(db, 'users', uid), payload);
    if (
      updates.displayName !== undefined &&
      auth.currentUser &&
      auth.currentUser.uid === uid
    ) {
      updateProfile(auth.currentUser, {
        displayName: String(payload.displayName),
      }).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function importInventoryItemsBatch(
  uid: string,
  existingItems: InventoryItem[],
  rows: {
    name: string;
    sku: string;
    category: string;
    quantity: number;
    price: number;
    lowStockThreshold: number;
  }[]
): Promise<{ createdCount: number; skippedCount: number }> {
  const existingSkus = new Set(
    existingItems.map((it) => it.sku.trim().toLowerCase())
  );
  const batch = writeBatch(db);
  let createdCount = 0;
  let skippedCount = 0;

  for (const row of rows.slice(0, 100)) {
    const cleanName = row.name.trim().slice(0, 160);
    const cleanSku = row.sku.trim().slice(0, 64).toUpperCase();
    if (!cleanName || !cleanSku || existingSkus.has(cleanSku.toLowerCase())) {
      skippedCount += 1;
      continue;
    }
    existingSkus.add(cleanSku.toLowerCase());
    const itemId = makeId('itm');
    batch.set(doc(db, 'items', itemId), {
      ownerId: uid,
      name: cleanName,
      sku: cleanSku,
      category: (row.category.trim() || 'General').slice(0, 80),
      quantity: safeInt(row.quantity, 0, 10_000_000),
      price: safeMoney(row.price),
      lowStockThreshold: safeInt(row.lowStockThreshold, 1, 1_000_000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    createdCount += 1;
  }

  if (createdCount === 0) {
    return { createdCount: 0, skippedCount };
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'items (sheet import batch)');
  }
  return { createdCount, skippedCount };
}

export async function importCustomersBatch(
  uid: string,
  existingCustomers: Customer[],
  rows: {
    name: string;
    phone?: string;
    email?: string;
    currentAddress?: string;
  }[]
): Promise<{ createdCount: number; skippedCount: number }> {
  const seenNames = new Set(
    existingCustomers.map((c) => c.name.trim().toLowerCase())
  );
  const seenPhones = new Set(
    existingCustomers
      .map((c) => c.phone.trim().toLowerCase())
      .filter(Boolean)
  );
  const seenEmails = new Set(
    existingCustomers
      .map((c) => (c.email || '').trim().toLowerCase())
      .filter(Boolean)
  );

  const batch = writeBatch(db);
  const nowIso = new Date().toISOString();
  let createdCount = 0;
  let skippedCount = 0;

  for (const row of rows.slice(0, 100)) {
    const cleanName = row.name.trim().slice(0, 160);
    const cleanPhone = (row.phone || '').trim().slice(0, 40);
    const cleanEmail = normalizeCustomerEmail(row.email, false);
    const cleanAddress = (row.currentAddress || '').trim().slice(0, 300);

    const dupByName = !cleanName || seenNames.has(cleanName.toLowerCase());
    const dupByPhone =
      Boolean(cleanPhone) && seenPhones.has(cleanPhone.toLowerCase());
    const dupByEmail =
      Boolean(cleanEmail) && seenEmails.has(cleanEmail.toLowerCase());

    if (dupByName || dupByPhone || dupByEmail) {
      skippedCount += 1;
      continue;
    }

    seenNames.add(cleanName.toLowerCase());
    if (cleanPhone) seenPhones.add(cleanPhone.toLowerCase());
    if (cleanEmail) seenEmails.add(cleanEmail.toLowerCase());

    const custId = makeId('cust');
    const addressHistory: CustomerAddressEntry[] = cleanAddress
      ? [
          {
            address: cleanAddress,
            recordedAt: nowIso,
            note: 'Imported from Google Workspace',
          },
        ]
      : [];

    batch.set(doc(db, 'customers', custId), {
      ownerId: uid,
      name: cleanName,
      phone: cleanPhone,
      email: cleanEmail,
      currentAddress: cleanAddress,
      addressHistory,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    createdCount += 1;
  }

  if (createdCount === 0) {
    return { createdCount: 0, skippedCount };
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'customers (import batch)');
  }
  return { createdCount, skippedCount };
}

export async function createInventoryItem(
  uid: string,
  existingItems: InventoryItem[],
  body: {
    name: string;
    sku: string;
    category: string;
    quantity: number;
    price: number;
    lowStockThreshold: number;
  }
): Promise<void> {
  const cleanName = body.name.trim().slice(0, 160);
  const cleanSku = body.sku.trim().slice(0, 64).toUpperCase();
  const cleanCategory = (body.category.trim() || 'General').slice(0, 80);

  if (!cleanName || !cleanSku) {
    throw new Error('Item name and SKU are required.');
  }
  if (existingItems.some((it) => it.sku.toLowerCase() === cleanSku.toLowerCase())) {
    throw new Error('An inventory item with this SKU already exists.');
  }

  const itemId = makeId('itm');
  const path = `items/${itemId}`;
  try {
    await setDoc(doc(db, 'items', itemId), {
      ownerId: uid,
      name: cleanName,
      sku: cleanSku,
      category: cleanCategory,
      quantity: safeInt(body.quantity, 0, 10_000_000),
      price: safeMoney(body.price),
      lowStockThreshold: safeInt(body.lowStockThreshold, 1, 1_000_000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateInventoryItem(
  itemId: string,
  body: {
    name?: string;
    category?: string;
    quantity?: number;
    price?: number;
    lowStockThreshold?: number;
  }
): Promise<void> {
  const path = `items/${itemId}`;
  const ref = doc(db, 'items', itemId);

  const keys = Object.keys(body).filter(
    (k) => body[k as keyof typeof body] !== undefined
  );
  if (keys.length === 1 && body.quantity !== undefined) {
    try {
      await updateDoc(ref, {
        quantity: safeInt(body.quantity, 0, 10_000_000),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
    return;
  }

  const updates: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (body.name !== undefined) {
    const cleanName = body.name.trim().slice(0, 160);
    if (!cleanName) throw new Error('Item name cannot be empty.');
    updates.name = cleanName;
  }
  if (body.category !== undefined) {
    updates.category = (body.category.trim() || 'General').slice(0, 80);
  }
  if (body.quantity !== undefined) {
    updates.quantity = safeInt(body.quantity, 0, 10_000_000);
  }
  if (body.price !== undefined) {
    updates.price = safeMoney(body.price);
  }
  if (body.lowStockThreshold !== undefined) {
    updates.lowStockThreshold = safeInt(body.lowStockThreshold, 1, 1_000_000);
  }

  try {
    await updateDoc(ref, updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteInventoryItem(itemId: string): Promise<void> {
  const path = `items/${itemId}`;
  try {
    await deleteDoc(doc(db, 'items', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createCustomerRecord(
  uid: string,
  body: {
    name: string;
    phone: string;
    email?: string;
    currentAddress: string;
    addressNote?: string;
  }
): Promise<void> {
  const cleanName = body.name.trim().slice(0, 160);
  if (!cleanName) throw new Error('Customer name is required.');

  const cleanPhone = body.phone.trim().slice(0, 40);
  const cleanEmail = normalizeCustomerEmail(body.email, true);
  const cleanAddress = body.currentAddress.trim().slice(0, 300);
  const nowIso = new Date().toISOString();
  const addressHistory: CustomerAddressEntry[] = cleanAddress
    ? [
        {
          address: cleanAddress,
          recordedAt: nowIso,
          note: body.addressNote?.trim().slice(0, 120) || 'Initial address',
        },
      ]
    : [];

  const custId = makeId('cust');
  const path = `customers/${custId}`;
  try {
    await setDoc(doc(db, 'customers', custId), {
      ownerId: uid,
      name: cleanName,
      phone: cleanPhone,
      email: cleanEmail,
      currentAddress: cleanAddress,
      addressHistory,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCustomerRecord(
  existingCustomer: Customer,
  body: {
    name?: string;
    phone?: string;
    email?: string;
    currentAddress?: string;
    addressNote?: string;
  }
): Promise<void> {
  const cleanName =
    body.name !== undefined
      ? body.name.trim().slice(0, 160)
      : existingCustomer.name;
  if (!cleanName) throw new Error('Customer name cannot be empty.');

  const cleanPhone =
    body.phone !== undefined
      ? body.phone.trim().slice(0, 40)
      : existingCustomer.phone;

  const cleanEmail =
    body.email !== undefined
      ? normalizeCustomerEmail(body.email, true)
      : normalizeCustomerEmail(existingCustomer.email, false);

  const nextAddress =
    body.currentAddress !== undefined
      ? body.currentAddress.trim().slice(0, 300)
      : existingCustomer.currentAddress;

  const addressHistory = [...existingCustomer.addressHistory];
  if (
    nextAddress &&
    nextAddress.toLowerCase() !==
      existingCustomer.currentAddress.trim().toLowerCase()
  ) {
    addressHistory.push({
      address: nextAddress,
      recordedAt: new Date().toISOString(),
      note: body.addressNote?.trim().slice(0, 120) || 'Updated address',
    });
  }

  const boundedHistory = addressHistory.slice(-50);
  const path = `customers/${existingCustomer.id}`;
  try {
    await updateDoc(doc(db, 'customers', existingCustomer.id), {
      name: cleanName,
      phone: cleanPhone,
      email: cleanEmail,
      currentAddress: nextAddress,
      addressHistory: boundedHistory,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCustomerRecord(customerId: string): Promise<void> {
  const path = `customers/${customerId}`;
  try {
    await deleteDoc(doc(db, 'customers', customerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createInvoiceAtomic(
  uid: string,
  state: {
    items: InventoryItem[];
    customers: Customer[];
    invoices: Invoice[];
    payments: Payment[];
    invoicePrefix?: string;
  },
  body: {
    customerId?: string;
    customerName: string;
    customerPhone?: string;
    customerEmail?: string;
    customerAddress?: string;
    items: InvoiceLineItem[];
    vatRate: number;
    paid: boolean;
    paymentMethod?: PaymentMethod;
    transactionId?: string;
  }
): Promise<Invoice> {
  const cleanName = body.customerName.trim().slice(0, 160);
  if (!cleanName || body.items.length === 0 || body.items.length > 50) {
    throw new Error('Customer name and 1–50 line items are required.');
  }

  const vatRate = Number(body.vatRate);
  if (!Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100) {
    throw new Error('VAT rate must be between 0% and 100%.');
  }

  const requestedTotals = new Map<string, number>();
  for (const line of body.items) {
    const invItem = state.items.find((it) => it.id === line.itemId);
    const qty = Math.trunc(Number(line.quantity));
    if (!invItem || !Number.isFinite(qty) || qty <= 0) {
      throw new Error('Each line item requires a valid item and positive integer quantity.');
    }
    requestedTotals.set(invItem.id, (requestedTotals.get(invItem.id) || 0) + qty);
  }

  const cleanPhone = (body.customerPhone || '').trim().slice(0, 40);
  const cleanEmail = normalizeCustomerEmail(body.customerEmail, true);
  const cleanAddress = (body.customerAddress || '').trim().slice(0, 300);
  const nowIso = new Date().toISOString();

  return runTransaction(db, async (tx) => {
    const inventory = new Map<string, Pick<InventoryItem, 'id' | 'quantity' | 'name' | 'sku' | 'price'>>();
    for (const [id, requested] of requestedTotals) {
      const snap = await tx.get(doc(db, 'items', id));
      if (!snap.exists()) throw new Error('Inventory item no longer exists.');
      const { quantity, name, sku, price } = snap.data();
      if (quantity < requested) {
        throw new Error(`Insufficient stock for ${name} (available: ${quantity}).`);
      }
      inventory.set(id, { id, quantity, name, sku, price });
    }
    // Firestore requires every transaction read to precede its first write.
    for (const [id, requested] of requestedTotals) {
      tx.update(doc(db, 'items', id), {
        quantity: inventory.get(id)!.quantity - requested,
        updatedAt: serverTimestamp(),
      });
    }

    // Authoritative unit prices from inventory
    const resolvedLines: InvoiceLineItem[] = body.items.map((line) => {
      const invItem = inventory.get(line.itemId)!;
      return {
        itemId: invItem.id,
        name: invItem.name,
        sku: invItem.sku,
        quantity: Math.trunc(Number(line.quantity)),
        price: invItem.price,
      };
    });

    // 2. Link or create Customer atomically
    const matchedCustomer = body.customerId
      ? state.customers.find((c) => c.id === body.customerId)
      : state.customers.find(
          (c) =>
            c.name.toLowerCase() === cleanName.toLowerCase() ||
            (cleanPhone && c.phone === cleanPhone) ||
            (cleanEmail && (c.email || '').toLowerCase() === cleanEmail.toLowerCase())
        );

    let resolvedCustomerId: string;
    let resolvedPhone = cleanPhone;
    let resolvedEmail = cleanEmail;
    let resolvedAddress = cleanAddress;

    if (matchedCustomer) {
      resolvedCustomerId = matchedCustomer.id;
      resolvedPhone = cleanPhone || matchedCustomer.phone;
      resolvedEmail = cleanEmail || normalizeCustomerEmail(matchedCustomer.email, false);
      resolvedAddress = cleanAddress || matchedCustomer.currentAddress;

      const needsAddressUpdate =
        Boolean(cleanAddress) &&
        cleanAddress.toLowerCase() !==
          matchedCustomer.currentAddress.trim().toLowerCase();
      const needsPhoneUpdate = Boolean(cleanPhone) && !matchedCustomer.phone;
      const needsEmailUpdate =
        Boolean(cleanEmail) &&
        cleanEmail.toLowerCase() !== (matchedCustomer.email || '').trim().toLowerCase();

      if (needsAddressUpdate || needsPhoneUpdate || needsEmailUpdate) {
        const nextHistory = [...matchedCustomer.addressHistory];
        if (needsAddressUpdate) {
          nextHistory.push({
            address: cleanAddress,
            recordedAt: nowIso,
            note: 'Updated via invoice',
          });
        }
        tx.update(doc(db, 'customers', matchedCustomer.id), {
          phone: resolvedPhone,
          email: resolvedEmail,
          currentAddress: resolvedAddress,
          addressHistory: nextHistory.slice(-50),
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      resolvedCustomerId = makeId('cust');
      const history: CustomerAddressEntry[] = cleanAddress
        ? [
            {
              address: cleanAddress,
              recordedAt: nowIso,
              note: 'Recorded on first invoice',
            },
          ]
        : [];
      tx.set(doc(db, 'customers', resolvedCustomerId), {
        ownerId: uid,
        name: cleanName,
        phone: cleanPhone,
        email: cleanEmail,
        currentAddress: cleanAddress,
        addressHistory: history,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // 3. Create Invoice
    const subtotal =
      Math.round(
        resolvedLines.reduce((sum, l) => sum + l.quantity * l.price, 0) * 100
      ) / 100;
    const safeVatRate = Math.round(vatRate * 100) / 100;
    const vat = Math.round(subtotal * (safeVatRate / 100) * 100) / 100;
    const total = Math.round((subtotal + vat) * 100) / 100;
    const prefix = sanitizeInvoicePrefix(state.invoicePrefix);
    const invoiceNumber = `${prefix}-${nextInvoiceSequence(state.invoices)}`;
    const invoiceId = makeId('inv');

    const isPaid = Boolean(body.paid);
    const paymentMethod: PaymentMethod | '' = isPaid
      ? body.paymentMethod || 'cash'
      : '';

    tx.set(doc(db, 'invoices', invoiceId), {
      ownerId: uid,
      invoiceNumber,
      customerId: resolvedCustomerId,
      customerName: cleanName,
      customerPhone: resolvedPhone,
      customerAddress: resolvedAddress,
      items: resolvedLines,
      subtotal,
      vatRate: safeVatRate,
      vat,
      total,
      paid: isPaid,
      paymentMethod,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 4. Optional immediate Payment
    if (isPaid && paymentMethod) {
      const txnId = body.transactionId?.trim()
        ? body.transactionId.trim().slice(0, 64).toUpperCase()
        : `${paymentMethod.slice(0, 3).toUpperCase()}-${crypto
            .randomUUID()
            .slice(0, 8)
            .toUpperCase()}`;

      if (state.payments.some((p) => p.transactionId === txnId)) {
        throw new Error('A payment with this Transaction ID already exists.');
      }

      tx.set(doc(db, 'payments', makeId('pay')), {
        ownerId: uid,
        invoiceId,
        invoiceNumber,
        customerName: cleanName,
        method: paymentMethod,
        transactionId: txnId,
        amount: total,
        status: 'completed',
        createdAt: serverTimestamp(),
      });
    }

    return {
      id: invoiceId,
      invoiceNumber,
      customerId: resolvedCustomerId,
      customerName: cleanName,
      customerPhone: resolvedPhone || undefined,
      customerEmail: resolvedEmail || undefined,
      customerAddress: resolvedAddress || undefined,
      items: resolvedLines,
      subtotal,
      vatRate: safeVatRate,
      vat,
      total,
      paid: isPaid,
      paymentMethod: paymentMethod || undefined,
      createdAt: nowIso,
    };
  });
}

export async function deleteInvoiceAndPayments(
  invoiceId: string,
  payments: Payment[]
): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'invoices', invoiceId));
  for (const p of payments) {
    if (p.invoiceId === invoiceId) {
      batch.delete(doc(db, 'payments', p.id));
    }
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `invoices/${invoiceId}`);
  }
}

export async function recordPaymentAtomic(
  uid: string,
  state: { invoices: Invoice[]; payments: Payment[] },
  body: {
    invoiceId: string;
    method: PaymentMethod;
    transactionId: string;
    amount: number;
  }
): Promise<void> {
  const cleanTxn = body.transactionId.trim().slice(0, 64).toUpperCase();
  if (!cleanTxn) throw new Error('Transaction ID is required.');
  const amount = Math.round(body.amount * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter a positive payment amount.');

  function checkReplay(prior: { invoiceId: string; amount: number; method: string }) {
    if (prior.invoiceId !== body.invoiceId || prior.amount !== amount || prior.method !== body.method) {
      throw new Error('A different payment already uses this Transaction ID.');
    }
  }

  const historic = state.payments.find((payment) => payment.transactionId === cleanTxn);
  if (historic) return checkReplay(historic);

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cleanTxn));
  const key = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const marker = doc(db, 'users', uid, 'paymentKeys', key);
  const invoiceRef = doc(db, 'invoices', body.invoiceId);
  const paymentId = makeId('pay');
  await runTransaction(db, async (tx) => {
    const prior = await tx.get(marker);
    if (prior.exists()) {
      const receipt = prior.data();
      return checkReplay({ invoiceId: receipt.invoiceId, amount: receipt.amount, method: receipt.method });
    }
    const snap = await tx.get(invoiceRef);
    if (!snap.exists()) throw new Error('Invoice not found.');
    const invoice = snap.data();
    if (invoice.paid) throw new Error('This invoice is already marked as paid.');
    const amountPaid = (Math.round((invoice.amountPaid ?? 0) * 100) + Math.round(amount * 100)) / 100;
    const paid = amountPaid >= invoice.total;
    tx.update(invoiceRef, {
      amountPaid, paid, lastPaymentId: paymentId,
      paymentMethod: paid ? body.method : '', updatedAt: serverTimestamp(),
    });
    const receipt = { invoiceId: body.invoiceId, method: body.method, amount };
    tx.set(marker, { ...receipt, paymentId });
    tx.set(doc(db, 'payments', paymentId), {
      ...receipt, ownerId: uid, invoiceNumber: invoice.invoiceNumber,
      customerName: invoice.customerName, transactionId: cleanTxn,
      status: 'completed', createdAt: serverTimestamp(),
    });
  });
}
