import fs from 'fs';
import path from 'path';
import type { Customer } from '../../types.ts';
import { inferInvoiceSeq } from '../../domain/invoiceNumber.ts';
import { createSeedData, type ShonchoyStore } from './seed.ts';

export class StoreCorruptError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'StoreCorruptError';
  }
}

export function storePath(): string {
  const dir = process.env.SHONCHOY_DATA_DIR
    ? path.resolve(process.env.SHONCHOY_DATA_DIR)
    : path.resolve(process.cwd(), 'data');
  return path.join(dir, 'shonchoy-db.json');
}

function dataDir(): string {
  return path.dirname(storePath());
}

function preserveAndThrow(error: unknown): never {
  const file = storePath();
  const broken = `${file}.broken-${Date.now()}`;
  fs.renameSync(file, broken);
  throw new StoreCorruptError(`Unable to read store data from ${file}. Preserved as ${broken}.`, {
    cause: error,
  });
}

export function readStore(): ShonchoyStore {
  if (!fs.existsSync(dataDir())) {
    fs.mkdirSync(dataDir(), { recursive: true });
  }
  if (!fs.existsSync(storePath())) {
    const seed = createSeedData();
    fs.writeFileSync(storePath(), JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
  try {
    const raw = fs.readFileSync(storePath(), 'utf-8');
    const parsed = JSON.parse(raw) as Partial<ShonchoyStore>;
    const seed = createSeedData();
    let dirty = false;

    const items = Array.isArray(parsed.items) ? parsed.items : seed.items;
    const invoices = Array.isArray(parsed.invoices) ? parsed.invoices : seed.invoices;
    const payments = Array.isArray(parsed.payments) ? parsed.payments : seed.payments;
    let customers: Customer[] = Array.isArray(parsed.customers) ? parsed.customers : [];

    if (!Array.isArray(parsed.customers)) {
      dirty = true;
      customers = [...seed.customers];
      for (const inv of invoices) {
        let matched = customers.find(
          (c) =>
            c.name.toLowerCase() === inv.customerName.toLowerCase() ||
            (inv.customerPhone && c.phone === inv.customerPhone)
        );
        if (!matched) {
          matched = {
            id: `cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: inv.customerName,
            phone: inv.customerPhone || '',
            currentAddress: inv.customerAddress || 'Dhaka, Bangladesh',
            addressHistory: [
              {
                address: inv.customerAddress || 'Dhaka, Bangladesh',
                recordedAt: inv.createdAt,
                note: 'Imported from invoice',
              },
            ],
            createdAt: inv.createdAt,
            updatedAt: inv.createdAt,
          };
          customers.push(matched);
        }
        if (!inv.customerId) {
          inv.customerId = matched.id;
        }
        if (!inv.customerAddress) {
          inv.customerAddress = matched.currentAddress;
        }
      }
    }

    const nextInvoiceSeq =
      typeof parsed.nextInvoiceSeq === 'number' && Number.isInteger(parsed.nextInvoiceSeq)
        ? parsed.nextInvoiceSeq
        : inferInvoiceSeq(invoices.map((inv) => inv.invoiceNumber));
    if (nextInvoiceSeq !== parsed.nextInvoiceSeq) dirty = true;

    const store: ShonchoyStore = { items, customers, invoices, payments, nextInvoiceSeq };
    if (dirty) {
      writeStore(store);
    }
    return store;
  } catch (error) {
    if (error instanceof StoreCorruptError) throw error;
    preserveAndThrow(error);
  }
}

function writeStore(store: ShonchoyStore): void {
  if (!fs.existsSync(dataDir())) {
    fs.mkdirSync(dataDir(), { recursive: true });
  }
  fs.writeFileSync(storePath(), JSON.stringify(store, null, 2), 'utf-8');
}

