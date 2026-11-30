import { randomBytes } from 'crypto';
import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { allocateInvoiceNumber, inferInvoiceSeq } from '../../domain/invoiceNumber.ts';
import {
  paisaToTaka,
  parsePaymentMethod,
  parseQuantity,
  parseVatRate,
  requirePositivePaisa,
  takaToPaisa,
  ValidationError,
} from '../../domain/money.ts';
import { settle } from '../../domain/payment.ts';
import type {
  Customer,
  CustomerAddressEntry,
  InventoryItem,
  Invoice,
  InvoiceLineItem,
  Payment,
  PaymentMethod,
} from '../../types.ts';
import { ConflictError, NotFoundError } from '../http.ts';
import { StoreCorruptError } from './jsonStore.ts';
import { createSeedData, type ShonchoyStore } from './seed.ts';
import type {
  CreateCustomerInput,
  CreateInvoiceInput,
  CreateItemInput,
  ListQuery,
  Page,
  RecordPaymentInput,
  Store,
  UpdateCustomerInput,
  UpdateItemInput,
} from './types.ts';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sku TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  price_paisa INTEGER NOT NULL CHECK (price_paisa > 0),
  low_stock_threshold INTEGER NOT NULL CHECK (low_stock_threshold >= 1),
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  current_address TEXT NOT NULL DEFAULT '',
  address_history_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT,
  customer_address TEXT,
  subtotal_paisa INTEGER NOT NULL,
  vat_rate REAL NOT NULL,
  vat_paisa INTEGER NOT NULL,
  total_paisa INTEGER NOT NULL,
  paid INTEGER NOT NULL CHECK (paid IN (0, 1)),
  payment_method TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS invoice_lines (
  invoice_id TEXT NOT NULL,
  line_no INTEGER NOT NULL,
  item_id TEXT NOT NULL,
  name TEXT NOT NULL,
  sku TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  price_paisa INTEGER NOT NULL CHECK (price_paisa > 0),
  PRIMARY KEY (invoice_id, line_no)
);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL,
  invoice_number TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('bkash', 'nagad', 'cash')),
  transaction_id TEXT NOT NULL UNIQUE,
  amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
  status TEXT NOT NULL CHECK (status = 'completed'),
  created_at TEXT NOT NULL
);
`;

type Row = Record<string, unknown>;

const handles = new WeakMap<Store, DatabaseSync>();

function asNumber(value: unknown): number {
  return typeof value === 'number' ? value : Number(value);
}

function asString(value: unknown): string {
  return String(value ?? '');
}

function pageBounds(query: ListQuery): { limit: number; offset: number } {
  const limit = query.limit === undefined ? 50 : query.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw new ValidationError('limit must be an integer from 1 to 200.');
  }
  const offset = query.cursor ? Number(query.cursor) : 0;
  if (!Number.isInteger(offset) || offset < 0) {
    throw new ValidationError('cursor must be a non-negative integer offset.');
  }
  return { limit, offset };
}

function pageFrom<T>(rows: T[], limit: number, offset: number): Page<T> {
  const more = rows.length > limit;
  return {
    data: more ? rows.slice(0, limit) : rows,
    nextCursor: more ? String(offset + limit) : null,
  };
}

function metaGet(db: DatabaseSync, key: string): string | null {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as Row | undefined;
  return row ? asString(row.value) : null;
}

function metaSet(db: DatabaseSync, key: string, value: string): void {
  db.prepare(
    `INSERT INTO meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value);
}

function itemFrom(row: Row): InventoryItem {
  return {
    id: asString(row.id),
    name: asString(row.name),
    sku: asString(row.sku),
    category: asString(row.category),
    quantity: asNumber(row.quantity),
    price: paisaToTaka(asNumber(row.price_paisa)),
    lowStockThreshold: asNumber(row.low_stock_threshold),
    updatedAt: asString(row.updated_at),
  };
}

function customerFrom(row: Row): Customer {
  return {
    id: asString(row.id),
    name: asString(row.name),
    phone: asString(row.phone),
    currentAddress: asString(row.current_address),
    addressHistory: JSON.parse(asString(row.address_history_json)) as CustomerAddressEntry[],
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
  };
}

function paymentFrom(row: Row): Payment {
  return {
    id: asString(row.id),
    invoiceId: asString(row.invoice_id),
    invoiceNumber: asString(row.invoice_number),
    customerName: asString(row.customer_name),
    method: asString(row.method) as PaymentMethod,
    transactionId: asString(row.transaction_id),
    amount: paisaToTaka(asNumber(row.amount_paisa)),
    status: 'completed',
    createdAt: asString(row.created_at),
  };
}

function linesFor(db: DatabaseSync, invoiceId: string): InvoiceLineItem[] {
  const rows = db
    .prepare(
      'SELECT item_id, name, sku, quantity, price_paisa FROM invoice_lines WHERE invoice_id = ? ORDER BY line_no'
    )
    .all(invoiceId) as Row[];
  return rows.map((row) => ({
    itemId: asString(row.item_id),
    name: asString(row.name),
    sku: asString(row.sku),
    quantity: asNumber(row.quantity),
    price: paisaToTaka(asNumber(row.price_paisa)),
  }));
}

function invoiceFrom(db: DatabaseSync, row: Row): Invoice {
  const method = row.payment_method ? (asString(row.payment_method) as PaymentMethod) : undefined;
  return {
    id: asString(row.id),
    invoiceNumber: asString(row.invoice_number),
    customerId: asString(row.customer_id),
    customerName: asString(row.customer_name),
    customerPhone: row.customer_phone ? asString(row.customer_phone) : undefined,
    customerAddress: row.customer_address ? asString(row.customer_address) : undefined,
    items: linesFor(db, asString(row.id)),
    subtotal: paisaToTaka(asNumber(row.subtotal_paisa)),
    vatRate: asNumber(row.vat_rate),
    vat: paisaToTaka(asNumber(row.vat_paisa)),
    total: paisaToTaka(asNumber(row.total_paisa)),
    paid: asNumber(row.paid) === 1,
    paymentMethod: method,
    createdAt: asString(row.created_at),
  };
}

function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function insertSnapshot(db: DatabaseSync, snapshot: ShonchoyStore): void {
  transaction(db, () => {
    const insertItem = db.prepare(
      `INSERT INTO items (id, name, sku, category, quantity, price_paisa, low_stock_threshold, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const item of snapshot.items) {
      insertItem.run(
        item.id,
        item.name,
        item.sku,
        item.category,
        item.quantity,
        takaToPaisa(item.price, 'price'),
        item.lowStockThreshold,
        item.updatedAt
      );
    }
    const insertCustomer = db.prepare(
      `INSERT INTO customers (id, name, phone, current_address, address_history_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const customer of snapshot.customers) {
      insertCustomer.run(
        customer.id,
        customer.name,
        customer.phone,
        customer.currentAddress,
        JSON.stringify(customer.addressHistory),
        customer.createdAt,
        customer.updatedAt
      );
    }
    const insertInvoice = db.prepare(
      `INSERT INTO invoices (
        id, invoice_number, customer_id, customer_name, customer_phone, customer_address,
        subtotal_paisa, vat_rate, vat_paisa, total_paisa, paid, payment_method, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertLine = db.prepare(
      `INSERT INTO invoice_lines (invoice_id, line_no, item_id, name, sku, quantity, price_paisa)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const invoice of snapshot.invoices) {
      insertInvoice.run(
        invoice.id,
        invoice.invoiceNumber,
        invoice.customerId ?? '',
        invoice.customerName,
        invoice.customerPhone ?? null,
        invoice.customerAddress ?? null,
        takaToPaisa(invoice.subtotal, 'subtotal'),
        invoice.vatRate,
        takaToPaisa(invoice.vat, 'vat'),
        takaToPaisa(invoice.total, 'total'),
        invoice.paid ? 1 : 0,
        invoice.paymentMethod ?? null,
        invoice.createdAt
      );
      invoice.items.forEach((line, index) => {
        insertLine.run(
          invoice.id,
          index + 1,
          line.itemId,
          line.name,
          line.sku,
          line.quantity,
          takaToPaisa(line.price, 'price')
        );
      });
    }
    const insertPayment = db.prepare(
      `INSERT INTO payments (
        id, invoice_id, invoice_number, customer_name, method, transaction_id, amount_paisa, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', ?)`
    );
    for (const payment of snapshot.payments) {
      insertPayment.run(
        payment.id,
        payment.invoiceId,
        payment.invoiceNumber,
        payment.customerName,
        parsePaymentMethod(payment.method),
        payment.transactionId,
        takaToPaisa(payment.amount, 'amount'),
        payment.createdAt
      );
    }
    metaSet(db, 'nextInvoiceSeq', String(snapshot.nextInvoiceSeq));
  });
}

export function migrateJsonFile(jsonPath: string, store: Store): void {
  const db = rawDatabase(store);
  if (metaGet(db, 'migratedFromJson') === '1') return;
  if (!fs.existsSync(jsonPath)) return;
  let parsed: ShonchoyStore;
  try {
    parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf-8')) as ShonchoyStore;
    if (!Array.isArray(parsed.items) || !Array.isArray(parsed.invoices)) {
      throw new Error('Store file is missing items or invoices.');
    }
    if (typeof parsed.nextInvoiceSeq !== 'number' || !Number.isInteger(parsed.nextInvoiceSeq)) {
      parsed.nextInvoiceSeq = inferInvoiceSeq(parsed.invoices.map((invoice) => invoice.invoiceNumber));
    }
  } catch (error) {
    if (error instanceof StoreCorruptError) throw error;
    const broken = `${jsonPath}.broken-${Date.now()}`;
    fs.renameSync(jsonPath, broken);
    throw new StoreCorruptError(`Unable to read store data from ${jsonPath}. Preserved as ${broken}.`, {
      cause: error,
    });
  }
  insertSnapshot(db, parsed);
  metaSet(db, 'migratedFromJson', '1');
}

export function openDatabase(filename: string): Store {
  if (filename !== ':memory:') {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
  }
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);
  const store = createStore(db);
  handles.set(store, db);
  return store;
}

export function rawDatabase(store: Store): DatabaseSync {
  const db = handles.get(store);
  if (!db) throw new Error('Store has no database handle.');
  return db;
}

function createStore(db: DatabaseSync): Store {
  return {
    listItems(query) {
      const { limit, offset } = pageBounds(query);
      const rows = db
        .prepare('SELECT * FROM items ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?')
        .all(limit + 1, offset) as Row[];
      return pageFrom(rows.map(itemFrom), limit, offset);
    },
    listCustomers(query) {
      const { limit, offset } = pageBounds(query);
      const rows = db
        .prepare('SELECT * FROM customers ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?')
        .all(limit + 1, offset) as Row[];
      return pageFrom(rows.map(customerFrom), limit, offset);
    },
    listInvoices(query) {
      const { limit, offset } = pageBounds(query);
      const rows = db
        .prepare('SELECT * FROM invoices ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?')
        .all(limit + 1, offset) as Row[];
      return pageFrom(
        rows.map((row) => invoiceFrom(db, row)),
        limit,
        offset
      );
    },
    listPayments(query) {
      const { limit, offset } = pageBounds(query);
      const rows = db
        .prepare('SELECT * FROM payments ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?')
        .all(limit + 1, offset) as Row[];
      return pageFrom(rows.map(paymentFrom), limit, offset);
    },
    createItem(input: CreateItemInput) {
      if (!input.name?.trim() || !input.sku?.trim()) {
        throw new ValidationError('Name, SKU, and a positive price are required.');
      }
      const pricePaisa = requirePositivePaisa(input.price, 'price');
      const quantity = Number.isInteger(input.quantity) && input.quantity >= 0 ? input.quantity : 0;
      const threshold =
        input.lowStockThreshold !== undefined
          ? Math.max(1, Number(input.lowStockThreshold) || 1)
          : Math.max(1, Number(process.env.LOW_STOCK_THRESHOLD) || 10);
      const sku = input.sku.trim().toUpperCase();
      const existing = db.prepare('SELECT id FROM items WHERE lower(sku) = lower(?)').get(sku) as
        | Row
        | undefined;
      if (existing) throw new ConflictError('An inventory item with this SKU already exists.');
      const id = newId('itm');
      const updatedAt = new Date().toISOString();
      db.prepare(
        `INSERT INTO items (id, name, sku, category, quantity, price_paisa, low_stock_threshold, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, input.name.trim(), sku, (input.category || 'General').trim(), quantity, pricePaisa, threshold, updatedAt);
      return itemFrom(db.prepare('SELECT * FROM items WHERE id = ?').get(id) as Row);
    },
    updateItem(id, patch: UpdateItemInput) {
      const current = db.prepare('SELECT * FROM items WHERE id = ?').get(id) as Row | undefined;
      if (!current) throw new NotFoundError('Inventory item not found.');
      const quantity =
        patch.quantity !== undefined ? Math.max(0, Math.trunc(Number(patch.quantity)) || 0) : asNumber(current.quantity);
      const pricePaisa =
        patch.price !== undefined ? requirePositivePaisa(patch.price, 'price') : asNumber(current.price_paisa);
      const threshold =
        patch.lowStockThreshold !== undefined
          ? Math.max(1, Number(patch.lowStockThreshold) || 1)
          : asNumber(current.low_stock_threshold);
      const updatedAt = new Date().toISOString();
      db.prepare(
        `UPDATE items SET name = ?, category = ?, quantity = ?, price_paisa = ?, low_stock_threshold = ?, updated_at = ? WHERE id = ?`
      ).run(
        patch.name !== undefined ? patch.name.trim() : asString(current.name),
        patch.category !== undefined ? patch.category.trim() : asString(current.category),
        quantity,
        pricePaisa,
        threshold,
        updatedAt,
        id
      );
      return itemFrom(db.prepare('SELECT * FROM items WHERE id = ?').get(id) as Row);
    },
    deleteItem(id) {
      const result = db.prepare('DELETE FROM items WHERE id = ?').run(id);
      if (Number(result.changes) === 0) throw new NotFoundError('Inventory item not found.');
    },
    createCustomer(input: CreateCustomerInput) {
      if (!input.name?.trim()) throw new ValidationError('Customer name is required.');
      const nowIso = new Date().toISOString();
      const address = (input.currentAddress || '').trim();
      const id = newId('cust');
      const history = address
        ? [{ address, recordedAt: nowIso, note: input.addressNote?.trim() || 'Initial address' }]
        : [];
      db.prepare(
        `INSERT INTO customers (id, name, phone, current_address, address_history_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(id, input.name.trim(), (input.phone || '').trim(), address, JSON.stringify(history), nowIso, nowIso);
      return customerFrom(db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as Row);
    },
    updateCustomer(id, patch: UpdateCustomerInput) {
      const current = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as Row | undefined;
      if (!current) throw new NotFoundError('Customer not found.');
      const customer = customerFrom(current);
      const nowIso = new Date().toISOString();
      const nextAddress =
        patch.currentAddress !== undefined ? patch.currentAddress.trim() : customer.currentAddress;
      const history = [...customer.addressHistory];
      if (nextAddress && nextAddress.toLowerCase() !== customer.currentAddress.trim().toLowerCase()) {
        history.push({
          address: nextAddress,
          recordedAt: nowIso,
          note: patch.addressNote?.trim() || 'Updated address',
        });
      }
      db.prepare(
        `UPDATE customers SET name = ?, phone = ?, current_address = ?, address_history_json = ?, updated_at = ? WHERE id = ?`
      ).run(
        patch.name !== undefined ? patch.name.trim() : customer.name,
        patch.phone !== undefined ? patch.phone.trim() : customer.phone,
        nextAddress,
        JSON.stringify(history),
        nowIso,
        id
      );
      return customerFrom(db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as Row);
    },
    deleteCustomer(id) {
      const result = db.prepare('DELETE FROM customers WHERE id = ?').run(id);
      if (Number(result.changes) === 0) throw new NotFoundError('Customer not found.');
    },
    createInvoice(input) {
      return transaction(db, () => insertInvoice(db, input));
    },
    deleteInvoice(id) {
      const existing = db.prepare('SELECT id FROM invoices WHERE id = ?').get(id) as Row | undefined;
      if (!existing) throw new NotFoundError('Invoice not found.');
      transaction(db, () => {
        const lines = db
          .prepare('SELECT item_id, quantity FROM invoice_lines WHERE invoice_id = ?')
          .all(id) as Row[];
        const restore = db.prepare('UPDATE items SET quantity = quantity + ?, updated_at = ? WHERE id = ?');
        const updatedAt = new Date().toISOString();
        for (const line of lines) {
          restore.run(asNumber(line.quantity), updatedAt, asString(line.item_id));
        }
        db.prepare('DELETE FROM payments WHERE invoice_id = ?').run(id);
        db.prepare('DELETE FROM invoice_lines WHERE invoice_id = ?').run(id);
        db.prepare('DELETE FROM invoices WHERE id = ?').run(id);
      });
    },
    recordPayment(input) {
      return transaction(db, () => insertPayment(db, input));
    },
    close() {
      db.close();
    },
  };
}

function insertInvoice(db: DatabaseSync, input: CreateInvoiceInput): Invoice {
  if (!input.customerName?.trim() || input.lines.length === 0) {
    throw new ValidationError('Customer name and at least one line item are required.');
  }
  const reserved = new Map<string, number>();
  const resolved: InvoiceLineItem[] = input.lines.map((line) => {
    const qty = parseQuantity(line.quantity);
    const item = db.prepare('SELECT * FROM items WHERE id = ?').get(line.itemId) as Row | undefined;
    if (!item) throw new ValidationError('Invalid line item or quantity.');
    const already = reserved.get(line.itemId) ?? 0;
    if (asNumber(item.quantity) < already + qty) {
      throw new ValidationError(
        `Insufficient stock for ${asString(item.name)} (available: ${asNumber(item.quantity) - already}).`
      );
    }
    reserved.set(line.itemId, already + qty);
    return {
      itemId: asString(item.id),
      name: asString(item.name),
      sku: asString(item.sku),
      quantity: qty,
      price: paisaToTaka(asNumber(item.price_paisa)),
    };
  });

  const nowIso = new Date().toISOString();
  const cleanName = input.customerName.trim();
  const cleanPhone = input.customerPhone?.trim() || '';
  const cleanAddress = input.customerAddress?.trim() || '';
  let customer = input.customerId
    ? (db.prepare('SELECT * FROM customers WHERE id = ?').get(input.customerId) as Row | undefined)
    : (db
        .prepare('SELECT * FROM customers WHERE lower(name) = lower(?) OR (? != \'\' AND phone = ?)')
        .get(cleanName, cleanPhone, cleanPhone) as Row | undefined);

  if (customer) {
    const current = customerFrom(customer);
    let history = current.addressHistory;
    let address = current.currentAddress;
    let phone = current.phone;
    let changed = false;
    if (cleanAddress && cleanAddress.toLowerCase() !== current.currentAddress.trim().toLowerCase()) {
      address = cleanAddress;
      history = [...history, { address: cleanAddress, recordedAt: nowIso, note: 'Updated via invoice' }];
      changed = true;
    }
    if (cleanPhone && !phone) {
      phone = cleanPhone;
      changed = true;
    }
    if (changed) {
      db.prepare(
        `UPDATE customers SET phone = ?, current_address = ?, address_history_json = ?, updated_at = ? WHERE id = ?`
      ).run(phone, address, JSON.stringify(history), nowIso, current.id);
      customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(current.id) as Row;
    }
  } else {
    const id = newId('cust');
    const history = cleanAddress
      ? [{ address: cleanAddress, recordedAt: nowIso, note: 'Recorded on first invoice' }]
      : [];
    db.prepare(
      `INSERT INTO customers (id, name, phone, current_address, address_history_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, cleanName, cleanPhone, cleanAddress, JSON.stringify(history), nowIso, nowIso);
    customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as Row;
  }

  const linked = customerFrom(customer!);
  const subtotalPaisa = resolved.reduce(
    (sum, line) => sum + line.quantity * takaToPaisa(line.price, 'price'),
    0
  );
  const vatRate = parseVatRate(input.vatRate);
  const vatPaisa = Math.round(subtotalPaisa * (vatRate / 100));
  const totalPaisa = subtotalPaisa + vatPaisa;
  const lastSeq = Number(metaGet(db, 'nextInvoiceSeq') ?? '1000');
  const allocated = allocateInvoiceNumber(lastSeq, new Date());
  const id = newId('inv');
  const paid = Boolean(input.notePayment);
  db.prepare(
    `INSERT INTO invoices (
      id, invoice_number, customer_id, customer_name, customer_phone, customer_address,
      subtotal_paisa, vat_rate, vat_paisa, total_paisa, paid, payment_method, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    allocated.invoiceNumber,
    linked.id,
    cleanName,
    cleanPhone || linked.phone || null,
    cleanAddress || linked.currentAddress || null,
    subtotalPaisa,
    vatRate,
    vatPaisa,
    totalPaisa,
    paid ? 1 : 0,
    input.notePayment?.method ?? null,
    nowIso
  );
  const insertLine = db.prepare(
    `INSERT INTO invoice_lines (invoice_id, line_no, item_id, name, sku, quantity, price_paisa)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  resolved.forEach((line, index) => {
    insertLine.run(
      id,
      index + 1,
      line.itemId,
      line.name,
      line.sku,
      line.quantity,
      takaToPaisa(line.price, 'price')
    );
    db.prepare('UPDATE items SET quantity = quantity - ?, updated_at = ? WHERE id = ?').run(
      line.quantity,
      nowIso,
      line.itemId
    );
  });
  metaSet(db, 'nextInvoiceSeq', String(allocated.seq));
  if (input.notePayment) {
    insertPayment(db, {
      invoiceId: id,
      method: input.notePayment.method,
      transactionId: input.notePayment.transactionId,
      amountTaka: paisaToTaka(totalPaisa),
    });
  }
  return invoiceFrom(db, db.prepare('SELECT * FROM invoices WHERE id = ?').get(id) as Row);
}

function insertPayment(db: DatabaseSync, input: RecordPaymentInput): Payment {
  const method = parsePaymentMethod(input.method);
  const amountPaisa = requirePositivePaisa(input.amountTaka, 'amount');
  const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(input.invoiceId) as
    | Row
    | undefined;
  if (!invoice) throw new NotFoundError('Invoice not found.');
  const cleanTxn = input.transactionId.trim().toUpperCase();
  const duplicate = db.prepare('SELECT id FROM payments WHERE transaction_id = ?').get(cleanTxn) as
    | Row
    | undefined;
  if (duplicate) throw new ConflictError('A payment with this Transaction ID already exists.');
  const paidRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paisa), 0) AS paid FROM payments WHERE invoice_id = ? AND status = 'completed'`
    )
    .get(input.invoiceId) as Row;
  const result = settle(asNumber(invoice.total_paisa), asNumber(paidRow.paid), amountPaisa);
  const id = newId('pay');
  const createdAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO payments (
      id, invoice_id, invoice_number, customer_name, method, transaction_id, amount_paisa, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', ?)`
  ).run(
    id,
    asString(invoice.id),
    asString(invoice.invoice_number),
    asString(invoice.customer_name),
    method,
    cleanTxn,
    amountPaisa,
    createdAt
  );
  const currentMethod = invoice.payment_method == null ? null : asString(invoice.payment_method);
  db.prepare('UPDATE invoices SET paid = ?, payment_method = ? WHERE id = ?').run(
    result.paid ? 1 : 0,
    result.paid ? method : currentMethod,
    asString(invoice.id)
  );
  return paymentFrom(db.prepare('SELECT * FROM payments WHERE id = ?').get(id) as Row);
}

export function seedIfEmpty(store: Store): void {
  const db = rawDatabase(store);
  const row = db.prepare('SELECT COUNT(*) AS count FROM items').get() as Row;
  if (asNumber(row.count) > 0 || metaGet(db, 'migratedFromJson') === '1') return;
  insertSnapshot(db, createSeedData());
}

function newId(prefix: string): string {
  return `${prefix}-${Date.now()}-${randomBytes(3).toString('hex')}`;
}
