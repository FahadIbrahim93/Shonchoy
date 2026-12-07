import { collected, due } from '../services/invoiceBalance';
import { invoiceCsvDate, toLocalDateString } from '../services/invoiceDates';
import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Search,
  Ban,
  X,
} from 'lucide-react';
import type { Invoice, Locale, Payment } from '../types';
import { formatBDT, TRANSLATIONS } from '../i18n';

interface InvoicesViewProps {
  locale: Locale;
  invoices: Invoice[];
  payments: Payment[];
  onOpenCreate: () => void;
  onSelectInvoice: (invoice: Invoice) => void;
  /** Opens the cancel dialog: invoices are cancelled with a credit note, never deleted. */
  onCancelInvoice: (invoice: Invoice) => void;
}

export const InvoicesView: React.FC<InvoicesViewProps> = ({
  locale,
  invoices,
  payments,
  onOpenCreate,
  onSelectInvoice,
  onCancelInvoice,
}) => {
  const t = TRANSLATIONS[locale];
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'paid' | 'unpaid'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const todayStr = toLocalDateString(new Date());
  const sevenDaysAgoStr = toLocalDateString(new Date(Date.now() - 6 * 86_400_000));
  const thirtyDaysAgoStr = toLocalDateString(new Date(Date.now() - 29 * 86_400_000));

  const applyPreset = (days: number) => {
    const end = new Date();
    const start = new Date(Date.now() - (days - 1) * 86_400_000);
    setStartDate(toLocalDateString(start));
    setEndDate(toLocalDateString(end));
  };

  const activePreset =
    endDate === todayStr && startDate === todayStr
      ? 'today'
      : endDate === todayStr && startDate === sevenDaysAgoStr
      ? '7d'
      : endDate === todayStr && startDate === thirtyDaysAgoStr
      ? '30d'
      : null;

  const hasDateFilter = Boolean(startDate || endDate);
  const hasAnyFilter = Boolean(search.trim() || filter !== 'all' || hasDateFilter);

  const clearAllFilters = () => {
    setSearch('');
    setFilter('all');
    setStartDate('');
    setEndDate('');
  };

  const txnIdsByInvoice = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const p of payments) {
      const existing = map.get(p.invoiceId);
      if (existing) {
        existing.push(p.transactionId);
      } else {
        map.set(p.invoiceId, [p.transactionId]);
      }
    }
    return map;
  }, [payments]);

  const filtered = invoices.filter((inv) => {
    if (filter === 'paid' && !inv.paid) return false;
    if (filter === 'unpaid' && (inv.paid || inv.cancelled)) return false;

    if (startDate || endDate) {
      const invTime = new Date(inv.createdAt).getTime();
      if (startDate) {
        const startMs = new Date(`${startDate}T00:00:00`).getTime();
        if (invTime < startMs) return false;
      }
      if (endDate) {
        const endMs = new Date(`${endDate}T23:59:59.999`).getTime();
        if (invTime > endMs) return false;
      }
    }

    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    const txnIds = txnIdsByInvoice.get(inv.id) || [];
    return (
      inv.customerName.toLowerCase().includes(q) ||
      inv.invoiceNumber.toLowerCase().includes(q) ||
      (inv.customerPhone?.toLowerCase().includes(q) ?? false) ||
      txnIds.some((id) => id.toLowerCase().includes(q))
    );
  });

  const filteredTotal = filtered.reduce((sum, inv) => sum + inv.total, 0);

  const escapeCsvCell = (value: string | number | undefined | null): string => {
    const raw = value == null ? '' : String(value);
    const str = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const handleDownloadCsv = () => {
    if (filtered.length === 0) return;

    const headers = [
      'Invoice Number',
      'Date',
      'Customer Name',
      'Customer Phone',
      'Item Count',
      'Line Items',
      'Subtotal (BDT)',
      'VAT Rate (%)',
      'VAT (BDT)',
      'Total (BDT)',
      'Status',
      'Payment Method',
      'Transaction ID',
    ];

    const rows = filtered.map((inv) => {
      const itemCount = inv.items.reduce((sum, l) => sum + l.quantity, 0);
      const lineItemsSummary = inv.items
        .map((l) => `${l.name} (${l.sku}) x${l.quantity}`)
        .join('; ');
      const paymentMethodLabel = inv.paymentMethod
        ? inv.paymentMethod === 'bkash'
          ? 'bKash'
          : inv.paymentMethod === 'nagad'
          ? 'Nagad'
          : 'Cash'
        : 'N/A';
      const txnSummary = (txnIdsByInvoice.get(inv.id) || []).join('; ');

      return [
        inv.invoiceNumber,
        invoiceCsvDate(inv.createdAt),
        inv.customerName,
        inv.customerPhone ?? '',
        itemCount,
        lineItemsSummary,
        inv.subtotal.toFixed(2),
        inv.vatRate,
        inv.vat.toFixed(2),
        inv.total.toFixed(2),
        inv.cancelled ? `Cancelled (${inv.creditNoteNumber || 'credit note'})` : inv.paid ? 'Paid' : 'Unpaid',
        paymentMethodLabel,
        txnSummary,
      ]
        .map(escapeCsvCell)
        .join(',');
    });

    const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const today = toLocalDateString(new Date());
    const suffix = filter === 'all' ? '' : `-${filter}`;
    const rangeSuffix =
      startDate || endDate ? `-${startDate || 'start'}-to-${endDate || 'today'}` : `-${today}`;

    const link = document.createElement('a');
    link.href = url;
    link.download = `shonchoy-invoices${suffix}${rangeSuffix}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full min-w-0 max-w-lg sm:flex-1 sm:min-w-48">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.searchInvoices}
              aria-label={t.searchInvoices}
              className="w-full pl-9 pr-9 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label={t.clearSearch}
                title={t.clearSearch}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['all', 'paid', 'unpaid'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  aria-pressed={filter === tab}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    filter === tab
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t[tab]}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors"
            >
              <Download size={14} /> {t.downloadCsv}
            </button>

          </div>
        </div>

        {/* Date Range Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap">
              <Calendar size={14} className="text-slate-400" />
              {t.dateRange}
            </span>

            <div className="grid w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:w-auto">
              <label className="sr-only" htmlFor="invoice-date-from">
                {t.fromDate}
              </label>
              <input
                id="invoice-date-from"
                type="date"
                value={startDate}
                max={endDate || undefined}
                onChange={(e) => setStartDate(e.target.value)}
                aria-label={t.fromDate}
                className="min-h-11 min-w-0 w-full px-1.5 sm:px-2.5 text-xs tabular-nums bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-emerald-600"
              />
              <span className="text-xs text-slate-400" aria-hidden="true">
                –
              </span>
              <label className="sr-only" htmlFor="invoice-date-to">
                {t.toDate}
              </label>
              <input
                id="invoice-date-to"
                type="date"
                value={endDate}
                min={startDate || undefined}
                onChange={(e) => setEndDate(e.target.value)}
                aria-label={t.toDate}
                className="min-h-11 min-w-0 w-full px-1.5 sm:px-2.5 text-xs tabular-nums bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-emerald-600"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => applyPreset(1)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activePreset === 'today'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.today}
              </button>
              <button
                type="button"
                onClick={() => applyPreset(7)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activePreset === '7d'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.last7Days}
              </button>
              <button
                type="button"
                onClick={() => applyPreset(30)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activePreset === '30d'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.last30Days}
              </button>
            </div>

            {hasAnyFilter && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap"
              >
                <X size={13} /> {t.clearFilters}
              </button>
            )}
          </div>

          <div className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
            {filtered.length} {t.matchingInvoices} · {formatBDT(filteredTotal)}
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm text-slate-500">{t.noInvoices}</p>
            <div className="flex items-center justify-center gap-3">
              {hasAnyFilter && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  {t.clearFilters}
                </button>
              )}
              <button
                type="button"
                onClick={onOpenCreate}
                className="px-4 py-2 text-xs font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700"
              >
                {t.createFirstInvoice}
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-xs text-slate-500">
                  <th className="py-3 px-5 font-medium">{t.invoiceNo}</th>
                  <th className="py-3 px-4 font-medium">{t.customer}</th>
                  <th className="py-3 px-4 font-medium">{t.date}</th>
                  <th className="py-3 px-4 font-medium text-right">{t.items}</th>
                  <th className="py-3 px-4 font-medium text-right">{t.vat}</th>
                  <th className="py-3 px-4 font-medium text-right">{t.total}</th>
                  <th className="py-3 px-4 font-medium">{t.status}</th>
                  <th className="py-3 px-5 font-medium text-right">{t.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((inv) => {
                  const txnIds = txnIdsByInvoice.get(inv.id) || [];
                  return (
                  <tr key={inv.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-5 font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                      <p>{inv.invoiceNumber}</p>
                      {txnIds.length > 0 && (
                        <p className="text-[11px] font-normal text-slate-500 mt-0.5">
                          {txnIds.join(', ')}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{inv.customerName}</p>
                      {inv.customerPhone && (
                        <p className="text-xs text-slate-500 font-mono">
                          {inv.customerPhone}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                      {new Date(inv.createdAt).toLocaleDateString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {inv.items.reduce((s, l) => s + l.quantity, 0)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">
                      {formatBDT(inv.vat)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatBDT(inv.total)}
                      {!!inv.amountPaid && !inv.paid && <div>{t.unpaid} · {formatBDT(due(inv))}</div>}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {inv.cancelled ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                          <Ban size={14} aria-hidden="true" /> {locale === 'bn' ? 'বাতিল' : 'Cancelled'}
                          {inv.creditNoteNumber ? ` · ${inv.creditNoteNumber}` : ''}
                        </span>
                      ) : inv.paid ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                          <CheckCircle2 size={14} /> {t.paid}
                          {inv.paymentMethod ? ` · ${inv.paymentMethod.toUpperCase()}` : ''}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                          <Clock size={14} /> {t.unpaid}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectInvoice(inv)}
                          title="View & Print"
                          className="p-1.5 text-slate-500 hover:text-emerald-700 rounded-md hover:bg-slate-100"
                        >
                          <Eye size={15} />
                        </button>
                        {!inv.cancelled && (
                          <button
                            type="button"
                            onClick={() => onCancelInvoice(inv)}
                            title={locale === 'bn' ? 'ইনভয়েস বাতিল করুন' : 'Cancel invoice'}
                            aria-label={`${locale === 'bn' ? 'ইনভয়েস বাতিল করুন' : 'Cancel invoice'} ${inv.invoiceNumber}`}
                            className="min-h-11 min-w-11 inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-red-600 rounded-md hover:bg-slate-100"
                          >
                            <Ban size={15} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
