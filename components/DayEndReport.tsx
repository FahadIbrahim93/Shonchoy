import React, { useMemo, useState } from 'react';
import { CalendarCheck, Download } from 'lucide-react';
import type { CreditNote, Invoice, Locale, Payment } from '../types';
import { formatBDT, TRANSLATIONS } from '../i18n';
import {
  buildDayEndReport,
  dayEndCsv,
  dayEndCsvFileName,
  dhakaDay,
  PAYMENT_METHODS,
  REPORT_TIME_ZONE,
} from '../services/dayEndReport';

// UI labels do not change the canonical English method labels used by CSV.
export const PAYMENT_VIEW_METHODS = {
  en: { cash: 'Cash', bkash: 'bKash', nagad: 'Nagad' },
  bn: { cash: 'নগদ টাকা', bkash: 'বিকাশ', nagad: 'নগদ' },
} as const;

interface DayEndReportProps {
  locale: Locale;
  invoices: Invoice[];
  payments: Payment[];
  creditNotes?: CreditNote[];
}

export const DayEndReport: React.FC<DayEndReportProps> = ({
  locale,
  invoices,
  payments,
  creditNotes = [],
}) => {
  const t = TRANSLATIONS[locale];
  const todayStr = dhakaDay(new Date());
  const [day, setDay] = useState(todayStr);
  const isToday = day === todayStr;

  const report = useMemo(
    () => buildDayEndReport(day, invoices, payments, creditNotes),
    [day, invoices, payments, creditNotes]
  );

  const handleDownload = () => {
    const blob = new Blob([dayEndCsv(report, isToday)], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = dayEndCsvFileName(report.day);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const remainingLabel = isToday ? t.dayEndRemainingToday : t.dayEndRemainingPast;

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-3 sm:p-5 space-y-4" aria-label={t.dayEndReport}>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <CalendarCheck aria-hidden="true" size={16} className="shrink-0 text-emerald-600" /> {t.dayEndReport}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {locale === 'bn' ? 'বাংলাদেশ সময়: রাত ১২টা থেকে পরের রাত ১২টা' : t.dayEndTimezone + ' ' + REPORT_TIME_ZONE}
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap items-end gap-2">
          <label className="flex min-w-0 flex-col gap-1 text-xs text-slate-700">
            {t.dayEndPickDay}
            <input
              type="date"
              value={day}
              max={todayStr}
              onChange={(e) => setDay(e.target.value || todayStr)}
              className="min-h-11 min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            />
          </label>
          {!isToday && (
            <button
              type="button"
              onClick={() => setDay(todayStr)}
              className="min-h-11 rounded-lg bg-slate-100 px-3 text-xs font-medium text-slate-700 hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            >
              {t.today}
            </button>
          )}
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
          >
            <Download aria-hidden="true" size={14} className="shrink-0" /> {t.downloadCsv}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg bg-slate-50 px-4 py-3" data-testid="day-end-sales">
          <p className="text-xs text-slate-500">{t.dayEndSales}</p>
          <p className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums [overflow-wrap:anywhere]">{formatBDT(report.salesTotal)}</p>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">{report.invoiceCount} {t.dayEndInvoiceCount}</p>
        </div>
        <div className="rounded-lg bg-slate-50 px-4 py-3" data-testid="day-end-credit-notes">
          <p className="text-xs text-slate-500">{t.dayEndCreditNotes}</p>
          <p className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums [overflow-wrap:anywhere]">{formatBDT(report.creditNotesTotal)}</p>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">{report.creditNoteCount} {t.dayEndCreditNoteCount}</p>
        </div>
        <div className="rounded-lg bg-slate-50 px-4 py-3" data-testid="day-end-net-sales">
          <p className="text-xs text-slate-500">{t.dayEndNetSales}</p>
          <p className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums [overflow-wrap:anywhere]">{formatBDT(report.netSalesTotal)}</p>
        </div>
        <div className="rounded-lg bg-slate-50 px-4 py-3" data-testid="day-end-collected">
          <p className="text-xs text-slate-500">{t.dayEndCollected}</p>
          <p className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums [overflow-wrap:anywhere]">{formatBDT(report.collectedTotal)}</p>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">{report.paymentCount} {t.dayEndPaymentCount}</p>
        </div>
        <div className="rounded-lg bg-slate-50 px-4 py-3 md:col-span-2 xl:col-span-4" data-testid="day-end-remaining">
          <p className="text-xs text-slate-500">{remainingLabel}</p>
          <p className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums [overflow-wrap:anywhere]">{formatBDT(report.remainingOnDayInvoices)}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {PAYMENT_METHODS.map((m) => (
          <div key={m} className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 rounded-lg border border-slate-200 px-3 py-2 sm:block" data-testid={`day-end-${m}`}>
            <p className="text-xs text-slate-500">{PAYMENT_VIEW_METHODS[locale][m]}</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-900 font-mono tabular-nums [overflow-wrap:anywhere]">{formatBDT(report.collectedByMethod[m])}</p>
          </div>
        ))}
      </div>
      {report.invoiceCount === 0 && report.paymentCount === 0 && report.creditNoteCount === 0 && (
        <p className="text-xs text-slate-500">{t.dayEndEmpty}</p>
      )}
      <p className="text-xs text-slate-600">{t.dayEndDueNote}</p>
    </section>
  );
};
