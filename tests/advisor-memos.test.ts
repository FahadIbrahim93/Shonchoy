import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { assertMemoAllowed } from '../server/advisor/allowlist';
import { buildMemos } from '../server/advisor/specialists';
import type { AdvisorMemo } from '../server/advisor/types';
import { openDatabase, seedIfEmpty } from '../server/store/sqlite';

describe('advisor memos', () => {
  it('keeps phone, street address, and transaction id out of the memos', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'shonchoy-memo-'));
    const store = openDatabase(path.join(dir, 'memo.sqlite'));
    const phone = '+880 1700-000001';
    const street = '12 Secret Road, Dhaka';
    const transactionId = 'TXN-SECRET-1';
    const item = store.createItem({
      name: 'Rice',
      sku: 'RICE-1',
      category: 'Staples',
      quantity: 2,
      price: 10,
      lowStockThreshold: 5,
    });
    store.createCustomer({ name: 'Ada', phone, currentAddress: street });
    const invoice = store.createInvoice({
      customerName: 'Ada',
      customerPhone: phone,
      customerAddress: street,
      lines: [{ itemId: item.id, quantity: 1 }],
      vatRate: 0,
    });
    store.recordPayment({
      invoiceId: invoice.id,
      method: 'cash',
      transactionId,
      amountTaka: 1,
    });

    const memos = buildMemos(store, ['inventory', 'receivables', 'forecast', 'payments'], new Date('2026-11-30T00:00:00.000Z'));
    const inventory = memos.find((memo) => memo.specialist === 'inventory');
    const receivables = memos.find((memo) => memo.specialist === 'receivables');
    const forecast = memos.find((memo) => memo.specialist === 'forecast');
    const payments = memos.find((memo) => memo.specialist === 'payments');
    const itemFact = (inventory?.facts.items as Array<Record<string, unknown>>)[0];
    expect(Object.keys(itemFact).sort()).toEqual(['name', 'priceTaka', 'quantity', 'sku', 'threshold']);
    const due = (receivables?.facts.invoices as Array<Record<string, unknown>>)[0];
    expect(Object.keys(due).sort()).toEqual(['customerName', 'invoiceNumber', 'outstandingTaka']);
    expect(forecast?.facts.method).toBe('heuristic');
    expect(forecast?.facts.dailyTrend).toBe(0.035);
    expect(forecast?.facts.weekdayAmplitude).toBe(0.08);
    const buckets = payments?.facts.buckets as Array<Record<string, unknown>>;
    expect(Object.keys(buckets[0]).sort()).toEqual(['count', 'method', 'sumTaka']);

    const leaked: AdvisorMemo = {
      specialist: 'receivables',
      generatedAt: '2026-11-30T00:00:00.000Z',
      facts: { customerName: phone, invoiceNumber: 'INV-1', outstandingTaka: 1 },
    };
    expect(() => assertMemoAllowed(leaked, [phone, street, transactionId])).toThrow(/redacted/);
    expect(() =>
      assertMemoAllowed(
        {
          specialist: 'payments',
          generatedAt: '2026-11-30T00:00:00.000Z',
          facts: { transactionId },
        },
        []
      )
    ).toThrow(/transactionId/);
    store.close();
  });
});
