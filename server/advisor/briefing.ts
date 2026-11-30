import type { AdvisorMemo } from './types.ts';

type Locale = 'en' | 'bn';

export function renderBriefing(memos: AdvisorMemo[], locale: Locale): string {
  const lines: string[] = [];
  for (const memo of memos) {
    lines.push(...sentences(memo, locale));
  }
  return lines.join(' ');
}

function sentences(memo: AdvisorMemo, locale: Locale): string[] {
  if (memo.specialist === 'inventory') {
    const items = Array.isArray(memo.facts.items)
      ? (memo.facts.items as Array<Record<string, unknown>>)
      : memo.facts.name
        ? [memo.facts]
        : [];
    if (items.length === 0) {
      return [locale === 'bn' ? 'কম মজুদ নেই।' : 'Low stock: none.'];
    }
    return items.map((item) =>
      locale === 'bn'
        ? `কম মজুদ: ${item.name} (${item.sku}) হাতে ${item.quantity}, সীমা ${item.threshold}।`
        : `Low stock: ${item.name} (${item.sku}) has ${item.quantity} on hand, threshold ${item.threshold}.`
    );
  }
  if (memo.specialist === 'receivables') {
    const invoices = Array.isArray(memo.facts.invoices)
      ? (memo.facts.invoices as Array<Record<string, unknown>>)
      : memo.facts.invoiceNumber
        ? [memo.facts]
        : [];
    if (invoices.length === 0) {
      return [locale === 'bn' ? 'বকেয়া ইনভয়েস নেই।' : 'No unpaid invoices.'];
    }
    return invoices.map((invoice) =>
      locale === 'bn'
        ? `${invoice.invoiceNumber}, ${invoice.customerName}, বকেয়া ৳${invoice.outstandingTaka}।`
        : `${invoice.invoiceNumber} for ${invoice.customerName} has ৳${invoice.outstandingTaka} outstanding.`
    );
  }
  if (memo.specialist === 'forecast') {
    return [
      locale === 'bn'
        ? `${memo.facts.date} তারিখের আনুমানিক পূর্বাভাস ৳${memo.facts.forecastRevenue}।`
        : `Heuristic forecast for ${memo.facts.date} is ৳${memo.facts.forecastRevenue}.`,
    ];
  }
  const buckets = Array.isArray(memo.facts.buckets)
    ? (memo.facts.buckets as Array<Record<string, unknown>>)
    : memo.facts.method
      ? [memo.facts]
      : [];
  if (buckets.length === 0) {
    return [locale === 'bn' ? 'সম্পন্ন পেমেন্ট নেই।' : 'No completed payments.'];
  }
  return buckets.map((bucket) =>
    locale === 'bn'
      ? `${bucket.method} সম্পন্ন পেমেন্ট: ${bucket.count}টি, মোট ৳${bucket.sumTaka}।`
      : `${bucket.method} completed payments: ${bucket.count}, total ৳${bucket.sumTaka}.`
  );
}
