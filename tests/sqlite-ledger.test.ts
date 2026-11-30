import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { ValidationError } from '../domain/money';
import { NotFoundError } from '../server/http';
import { openDatabase, rawDatabase } from '../server/store/sqlite';

describe('sqlite ledger', () => {
  it('settles in paisa and pages invoices', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'shonchoy-sqlite-'));
    const store = openDatabase(path.join(dir, 'ledger.sqlite'));
    const rice = store.createItem({
      name: 'Miniket Premium Rice (50kg)',
      sku: 'SHN-RICE-050',
      category: 'Staples',
      quantity: 42,
      price: 3450,
      lowStockThreshold: 12,
    });
    const invoice = store.createInvoice({
      customerName: 'Audit Probe',
      lines: [{ itemId: rice.id, quantity: 5 }],
      vatRate: 5,
    });
    const db = rawDatabase(store);
    const item = db.prepare('SELECT quantity, price_paisa FROM items WHERE id = ?').get(rice.id) as {
      quantity: number;
      price_paisa: number;
    };
    const line = db.prepare('SELECT price_paisa FROM invoice_lines WHERE invoice_id = ?').get(invoice.id) as {
      price_paisa: number;
    };
    expect(item.quantity).toBe(37);
    expect(item.price_paisa).toBe(345000);
    expect(line.price_paisa).toBe(345000);

    store.recordPayment({
      invoiceId: invoice.id,
      method: 'cash',
      transactionId: 'PARTIAL-1',
      amountTaka: 1,
    });
    const open = store.listInvoices({ limit: 50 }).data.find((row) => row.id === invoice.id);
    expect(open?.paid).toBe(false);

    store.recordPayment({
      invoiceId: invoice.id,
      method: 'cash',
      transactionId: 'REST-1',
      amountTaka: (open?.total ?? 0) - 1,
    });
    const settled = store.listInvoices({ limit: 50 }).data.find((row) => row.id === invoice.id);
    expect(settled?.paid).toBe(true);
    expect(() =>
      store.recordPayment({
        invoiceId: invoice.id,
        method: 'cash',
        transactionId: 'AGAIN-1',
        amountTaka: 1,
      })
    ).toThrow(ValidationError);

    expect(() =>
      store.recordPayment({
        invoiceId: invoice.id,
        method: 'bitcoin' as 'cash',
        transactionId: 'COIN-1',
        amountTaka: 1,
      })
    ).toThrow(ValidationError);

    store.createInvoice({
      customerName: 'Second Probe',
      lines: [{ itemId: rice.id, quantity: 1 }],
      vatRate: 5,
    });
    const page = store.listInvoices({ limit: 1 });
    expect(page.data).toHaveLength(1);
    expect(page.nextCursor).not.toBeNull();
    expect(() => store.listInvoices({ limit: 201 })).toThrow(ValidationError);

    store.deleteInvoice(invoice.id);
    const restored = db.prepare('SELECT quantity FROM items WHERE id = ?').get(rice.id) as { quantity: number };
    const paymentCount = db.prepare('SELECT COUNT(*) AS n FROM payments WHERE invoice_id = ?').get(invoice.id) as {
      n: number;
    };
    expect(restored.quantity).toBe(41);
    expect(paymentCount.n).toBe(0);
    expect(store.listInvoices({ limit: 50 }).data.some((row) => row.id === invoice.id)).toBe(false);
    expect(() => store.deleteInvoice(invoice.id)).toThrow(NotFoundError);
    store.close();
  });
});
