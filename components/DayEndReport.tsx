import React, { useMemo, useState } from 'react';
import { CalendarCheck, Download } from 'lucide-react';
import type { Invoice, Locale, Payment } from '../types';
import { formatBDT, TRANSLATIONS } from '../i18n';
import {
  buildDayEndReport,
  dayEndCsv,
  dayEndCsvFileName,
  dhakaDay,
  METHOD_LABEL,
  PAYMENT_METHODS,
  REPORT_TIME_ZONE,
} from '../services/dayEndReport';

interface DayEndReportProps {
  locale: Locale;
  invoices: Invoice[];
  payments: Payment[];
}

export const DayEndReport: React.FC<DayEndReportProps> = ({ locale, invoices, payments }) => {
  const t = TRANSLATIONS[locale];
  const todayStr = dhakaDay(new Date());
  const [day, setDay] = useState(todayStr);
  const isToday = day === todayStr;

  const report = useMemo(() => buildDayEndReport(day, invoices, payments), [day, invoices, payments]);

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
    <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4" aria-label={t.dayEndReport}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <CalendarCheck size={16} className="text-emerald-600" /> {t.dayEndReport}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {t.dayEndTimezone} {REPORT_TIME_ZONE}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs text-slate-600">
            {t.dayEndPickDay}
            <input
              type="date"
              value={day}
              max={todayStr}
              onChange={(e) => setDay(e.target.value || todayStr)}
              className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
            />
          </label>
          {!isToday && (
            <button
              type="button"
              onClick={() => setDay(todayStr)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
            >
              {t.today}
            </button>
          )}
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
          >
            <Download size={14} /> {t.downloadCsv}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-lg bg-slate-50 px-4 py-3" data-testid="day-end-sales">
          <p className="text-xs text-slate-500">{t.dayEndSales}</p>
          <p className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">{formatBDT(report.salesTotal)}</p>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">{report.invoiceCount} {t.dayEndInvoiceCount}</p>
        </div>
        <div className="rounded-lg bg-slate-50 px-4 py-3" data-testid="day-end-collected">
          <p className="text-xs text-slate-500">{t.dayEndCollected}</p>
          <p className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">{formatBDT(report.collectedTotal)}</p>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">{report.paymentCount} {t.dayEndPaymentCount}</p>
        </div>
        <div className="rounded-lg bg-slate-50 px-4 py-3" data-testid="day-end-remaining">
          <p className="text-xs text-slate-500">{remainingLabel}</p>
          <p className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">{formatBDT(report.remainingOnDayInvoices)}</p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {PAYMENT_METHODS.map((m) => (
          <div key={m} className="rounded-lg border border-slate-200 px-3 py-2" data-testid={`day-end-${m}`}>
            <p className="text-xs text-slate-500">{METHOD_LABEL[m]}</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-900 font-mono tabular-nums">{formatBDT(report.collectedByMethod[m])}</p>
          </div>
        ))}
      </div>
      {report.invoiceCount === 0 && report.paymentCount === 0 && (
        <p className="text-xs text-slate-500">{t.dayEndEmpty}</p>
      )}
      <p className="text-xs text-slate-400">{t.dayEndDueNote}</p>
    </section>
  );
};
