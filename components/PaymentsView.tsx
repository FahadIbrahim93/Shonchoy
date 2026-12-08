import React, { useEffect, useState } from 'react';
import { CheckCircle2, Search, Smartphone, Banknote } from 'lucide-react';
import type { Locale, Payment, PaymentMethod } from '../types';
import type { CollectionSummary } from '../services/paymentCollections';
import { DayEndReport, PAYMENT_VIEW_METHODS } from './DayEndReport';
import { ledgerApi } from '../services/ledgerApi';
import { formatBDT, TRANSLATIONS } from '../i18n';

interface PaymentsViewProps {
  locale: Locale;
  payments: Payment[];
}

export const PaymentsView: React.FC<PaymentsViewProps> = ({
  locale,
  payments,
}) => {
  const t = TRANSLATIONS[locale];
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [summary, setSummary] = useState<CollectionSummary | null>(null);
  const [summaryStatus, setSummaryStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [summaryReload, setSummaryReload] = useState(0);

  const filtered = payments.filter((p) => {
    if (methodFilter !== 'all' && (p.needsReview || p.method !== methodFilter)) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      p.transactionId.toLowerCase().includes(q) ||
      p.customerName.toLowerCase().includes(q) ||
      p.invoiceNumber.toLowerCase().includes(q)
    );
  });

  // All-time money: collected before refunds, refunded on credit notes, and
  // net (what the shop still holds). Server-computed so a history longer than
  // the live-listener window cannot under-report; same refund rule as day-end.
  useEffect(() => {
    let cancelled = false;
    setSummaryStatus('loading');
    ledgerApi
      .collections()
      .then((next) => {
        if (cancelled) return;
        setSummary(next);
        setSummaryStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setSummaryStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [summaryReload]);

  const methods = PAYMENT_VIEW_METHODS[locale];
  const historyTitle = locale === 'bn' ? 'পেমেন্টের ইতিহাস' : 'Payment history';
  const filterLabel = locale === 'bn' ? 'পেমেন্টের ধরন' : 'Payment method filter';
  const totalTitle = locale === 'bn' ? 'এখন পর্যন্ত মোট আদায় (ফেরত বাদে)' : 'All-time collections (after refunds)';
  const splitCopy = locale === 'bn'
    ? { collected: 'ফেরতের আগে আদায়', refunded: 'ফেরত দেওয়া', net: 'নিট (হাতে থাকা)', line: 'আদায়', back: 'ফেরত' }
    : { collected: 'Collected before refunds', refunded: 'Refunded', net: 'Net (kept)', line: 'Collected', back: 'Refunded' };
  const minus = (value: number) => (value > 0 ? '−' : '') + formatBDT(value);
  const totals = [
    { method: 'bkash', label: locale === 'bn' ? 'বিকাশ (নিট)' : 'bKash (net)', Icon: Smartphone, color: 'text-pink-600' },
    { method: 'nagad', label: locale === 'bn' ? 'নগদ (নিট)' : 'Nagad (net)', Icon: Smartphone, color: 'text-amber-600' },
    { method: 'cash', label: locale === 'bn' ? 'ক্যাশ (নিট)' : 'Cash (net)', Icon: Banknote, color: 'text-emerald-700' },
  ] as const;
  const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700';
  const dateFormat = new Intl.DateTimeFormat(locale === 'bn' ? 'bn-BD' : 'en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
  });
  const paymentDate = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : dateFormat.format(date);
  };
  const paymentMethod = (p: Payment) => p.needsReview ? t.paymentNeedsReview : methods[p.method];
  const paymentStatus = (p: Payment) => p.needsReview ? t.paymentNeedsReview
    : p.status === 'completed' ? t.completed : p.status === 'pending' ? t.pending : t.failed;
  const status = (p: Payment) => (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${
      !p.needsReview && p.status === 'completed' ? 'text-emerald-800' : 'text-slate-700'
    }`}>
      {!p.needsReview && p.status === 'completed' && <CheckCircle2 aria-hidden="true" size={13} className="shrink-0" />}
      {paymentStatus(p)}
    </span>
  );

  return (
    <div className="space-y-6">
      <DayEndReport locale={locale} />

      <section aria-label={totalTitle} className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-800">{totalTitle}</h2>
        {summaryStatus === 'error' && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            <span>{t.totalsLoadError}</span>
            <button
              type="button"
              onClick={() => setSummaryReload((n) => n + 1)}
              className={`min-h-11 rounded-lg border border-red-300 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-100 ${focus}`}
            >
              {t.totalsRetry}
            </button>
          </div>
        )}
        {summaryStatus !== 'error' && !summary && (
          <p role="status" className="rounded-lg bg-slate-50 p-4 text-center text-sm text-slate-600">
            {t.totalsLoading}
          </p>
        )}
        {summary && (
          <>
            <dl className="grid grid-cols-1 gap-x-4 gap-y-1 rounded-xl border border-slate-200 bg-white p-3 text-sm sm:grid-cols-3 sm:p-4">
              {([
                [splitCopy.collected, formatBDT(summary.collectedTotal)],
                [splitCopy.refunded, minus(summary.refundedTotal)],
                [splitCopy.net, formatBDT(summary.netTotal)],
              ] as const).map(([label, value], index) => (
                <div key={label} className="flex min-w-0 items-baseline justify-between gap-2 sm:block">
                  <dt className="text-xs text-slate-600">{label}</dt>
                  <dd className={`font-mono tabular-nums [overflow-wrap:anywhere] ${index === 2 ? 'font-semibold text-slate-900' : 'text-slate-800'}`}>{value}</dd>
                </div>
              ))}
            </dl>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {totals.map(({ method, label, Icon, color }) => (
                <div key={method} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-5">
                  <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700">
                    <span>{label}</span>
                    <Icon aria-hidden="true" size={15} className={`shrink-0 ${color}`} />
                  </div>
                  <p className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-slate-900 [overflow-wrap:anywhere]">
                    {formatBDT(summary.netByMethod[method])}
                  </p>
                  <p className="mt-1 text-xs text-slate-600 tabular-nums [overflow-wrap:anywhere]">
                    {splitCopy.line} {formatBDT(summary.collectedByMethod[method])} · {splitCopy.back} {minus(summary.refundedByMethod[method])}
                  </p>
                </div>
              ))}
            </div>
          </>
        )}
        {summaryStatus === 'loading' && summary && (
          <p role="status" className="text-xs text-slate-500">{t.totalsLoading}</p>
        )}
      </section>

      <section aria-label={historyTitle} className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-800">{historyTitle}</h2>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <label className="relative w-full min-w-0 sm:max-w-xs">
            <span className="sr-only">{t.searchPayments}</span>
            <Search aria-hidden="true" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.searchPayments}
              className={`min-h-11 w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm ${focus}`}
            />
          </label>
          <div role="group" aria-label={filterLabel} className="grid w-full min-w-0 grid-cols-4 gap-1 rounded-lg bg-slate-100 p-1 sm:w-auto">
            {(['all', 'bkash', 'nagad', 'cash'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={methodFilter === m}
                onClick={() => setMethodFilter(m)}
                className={`min-h-11 min-w-0 rounded-md px-1 text-xs font-medium leading-tight sm:px-3 ${focus} ${
                  methodFilter === m ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                {m === 'all' ? t.all : methods[m]}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <p role="status" className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">{t.noPayments}</p>
        ) : (
          <>
            <ul className="space-y-2 lg:hidden" aria-label={historyTitle}>
              {filtered.map((p) => (
                <li key={p.id} className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-1">
                    <p className="min-w-0 font-semibold text-slate-900 [overflow-wrap:anywhere]">{p.customerName}</p>
                    <p className="min-w-0 font-mono font-semibold tabular-nums text-slate-900 [overflow-wrap:anywhere]">{formatBDT(p.amount)}</p>
                  </div>
                  <dl className="mt-2 grid min-w-0 grid-cols-2 gap-x-2 gap-y-2 text-xs">
                    <div className="min-w-0"><dt className="text-slate-600">{t.transactionId}</dt><dd className="font-mono text-slate-900 [overflow-wrap:anywhere]">{p.transactionId}</dd></div>
                    <div className="min-w-0"><dt className="text-slate-600">{t.invoiceNo}</dt><dd className="font-mono text-slate-900 [overflow-wrap:anywhere]">{p.invoiceNumber}</dd></div>
                    <div className="min-w-0"><dt className="text-slate-600">{t.method}</dt><dd>{paymentMethod(p)}</dd></div>
                    <div className="min-w-0"><dt className="text-slate-600">{t.date}</dt><dd>{paymentDate(p.createdAt)}</dd></div>
                    <div className="col-span-2"><dt className="sr-only">{t.status}</dt><dd>{status(p)}</dd></div>
                  </dl>
                </li>
              ))}
            </ul>
            <div role="region" aria-label={historyTitle} tabIndex={0} className={`hidden overflow-x-auto rounded-xl border border-slate-200 bg-white lg:block ${focus}`}>
              <table className="w-full text-sm">
                <caption className="sr-only">{historyTitle}</caption>
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-700">
                    <th scope="col" className="px-4 py-3 font-medium">{t.transactionId}</th>
                    <th scope="col" className="px-4 py-3 font-medium">{t.invoiceNo}</th>
                    <th scope="col" className="px-4 py-3 font-medium">{t.customer}</th>
                    <th scope="col" className="px-4 py-3 font-medium">{t.method}</th>
                    <th scope="col" className="px-4 py-3 font-medium">{t.date}</th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">{t.amount}</th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">{t.status}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900 [overflow-wrap:anywhere]">{p.transactionId}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 [overflow-wrap:anywhere]">{p.invoiceNumber}</td>
                      <td className="px-4 py-3 font-medium text-slate-900 [overflow-wrap:anywhere]">{p.customerName}</td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-700">{paymentMethod(p)}</td>
                      <td className="px-4 py-3 text-xs text-slate-700">{paymentDate(p.createdAt)}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">{formatBDT(p.amount)}</td>
                      <td className="px-4 py-3 text-right">{status(p)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
