import {
  FORECAST_BASELINE_TAKA,
  FORECAST_DAILY_TREND,
  FORECAST_METHOD,
  FORECAST_WEEKDAY_AMPLITUDE,
  FORECAST_WEEKDAY_FREQUENCY,
  buildForecast,
} from '../../domain/forecast.ts';
import { paisaToTaka, takaToPaisa } from '../../domain/money.ts';
import type { Invoice, Payment } from '../../types.ts';
import { allInvoices } from '../routes/forecast.ts';
import type { Store } from '../store/types.ts';
import { assertMemoAllowed } from './allowlist.ts';
import type { AdvisorMemo, SpecialistName } from './types.ts';

function everyPage<T>(read: (cursor: string | null) => { data: T[]; nextCursor: string | null }): T[] {
  const rows: T[] = [];
  let cursor: string | null = null;
  do {
    const page = read(cursor);
    rows.push(...page.data);
    cursor = page.nextCursor;
  } while (cursor);
  return rows;
}

function bannedValues(store: Store): string[] {
  const customers = everyPage((cursor) => store.listCustomers({ limit: 200, cursor }));
  const payments = everyPage((cursor) => store.listPayments({ limit: 200, cursor }));
  const values: string[] = [];
  for (const customer of customers) {
    values.push(customer.phone, customer.currentAddress);
    for (const entry of customer.addressHistory) values.push(entry.address);
  }
  for (const payment of payments) values.push(payment.transactionId);
  return values;
}

function outstandingTaka(invoice: Invoice, payments: Payment[]): number {
  const completed = payments
    .filter((payment) => payment.invoiceId === invoice.id && payment.status === 'completed')
    .reduce((sum, payment) => sum + takaToPaisa(payment.amount, 'amount'), 0);
  return paisaToTaka(takaToPaisa(invoice.total, 'total') - completed);
}

function memoFor(store: Store, name: SpecialistName, now: Date): AdvisorMemo {
  const generatedAt = now.toISOString();
  if (name === 'inventory') {
    const items = everyPage((cursor) => store.listItems({ limit: 200, cursor })).filter(
      (item) => item.quantity <= item.lowStockThreshold
    );
    return {
      specialist: name,
      generatedAt,
      facts: {
        items: items.map((item) => ({
          name: item.name,
          sku: item.sku,
          quantity: item.quantity,
          threshold: item.lowStockThreshold,
          priceTaka: item.price,
        })),
      },
    };
  }
  if (name === 'receivables') {
    const invoices = allInvoices(store);
    const payments = everyPage((cursor) => store.listPayments({ limit: 200, cursor }));
    return {
      specialist: name,
      generatedAt,
      facts: {
        invoices: invoices
          .map((invoice) => ({
            invoiceNumber: invoice.invoiceNumber,
            customerName: invoice.customerName,
            outstandingTaka: outstandingTaka(invoice, payments),
          }))
          .filter((row) => row.outstandingTaka > 0),
      },
    };
  }
  if (name === 'forecast') {
    const points = buildForecast(allInvoices(store));
    const next = points.find((point) => point.forecastRevenue !== null && point.actualRevenue === null) ?? points[0];
    return {
      specialist: name,
      generatedAt,
      facts: {
        method: FORECAST_METHOD,
        dailyTrend: FORECAST_DAILY_TREND,
        weekdayAmplitude: FORECAST_WEEKDAY_AMPLITUDE,
        weekdayFrequency: FORECAST_WEEKDAY_FREQUENCY,
        baselineTaka: FORECAST_BASELINE_TAKA,
        date: next?.date ?? generatedAt.slice(0, 10),
        forecastRevenue: next?.forecastRevenue ?? 0,
      },
    };
  }
  const payments = store.listPayments({ limit: 50 }).data;
  const buckets = (['bkash', 'nagad', 'cash'] as const).map((method) => {
    const rows = payments.filter((payment) => payment.method === method && payment.status === 'completed');
    const sumPaisa = rows.reduce((sum, payment) => sum + takaToPaisa(payment.amount, 'amount'), 0);
    return { method, count: rows.length, sumTaka: paisaToTaka(sumPaisa) };
  });
  return { specialist: name, generatedAt, facts: { buckets } };
}

export function buildMemos(store: Store, names: SpecialistName[], now: Date): AdvisorMemo[] {
  const banned = bannedValues(store);
  const memos = names.map((name) => memoFor(store, name, now));
  for (const memo of memos) assertMemoAllowed(memo, banned);
  return memos;
}
