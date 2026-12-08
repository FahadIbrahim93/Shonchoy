import React from 'react';
import { CheckCircle2, Clock } from 'lucide-react';
import type { Invoice, Locale, UserBusinessProfile } from '../../types';
import { formatBDT, formatMsg, TRANSLATIONS } from '../../i18n';
import { due } from '../../services/invoiceBalance';
import { getAccentTheme } from '../../services/theme';

interface InvoiceSheetProps {
  locale: Locale;
  invoice: Invoice;
  customerEmail?: string;
  businessProfile: UserBusinessProfile | null;
}

export const InvoiceSheet: React.FC<InvoiceSheetProps> = ({
  locale,
  invoice,
  customerEmail,
  businessProfile,
}) => {
  const t = TRANSLATIONS[locale];
  const theme = getAccentTheme(businessProfile?.brandAccent);
  const companyName = businessProfile?.businessName?.trim() || 'Shonchoy';
  const taxLabel = businessProfile?.taxLabel?.trim() || t.vat;
  const termsDays = businessProfile?.paymentTermsDays ?? 7;
  const templateStyle = businessProfile?.invoiceTemplateStyle || 'classic';
  const showAddress = businessProfile?.showCustomerAddressOnInvoice !== false;
  const hasCompanyContact = Boolean(
    businessProfile?.businessAddress?.trim() ||
      businessProfile?.businessPhone?.trim() ||
      businessProfile?.businessEmail?.trim() ||
      businessProfile?.binOrTin?.trim()
  );

  const resolvedCustomerEmail = (invoice.customerEmail || customerEmail || '').trim();
  const issueDate = new Date(invoice.createdAt);
  const dueDate = new Date(issueDate.getTime() + termsDays * 86_400_000);

  return (
    <div className={templateStyle === 'compact' ? 'p-6 space-y-4' : 'p-8 space-y-6'}>
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p
            className="text-xl font-bold"
            style={{ color: theme.swatchHex }}
          >
            {companyName}
          </p>
          {templateStyle !== 'compact' && hasCompanyContact ? (
            <div className="text-xs text-slate-500 mt-1 space-y-0.5">
              {businessProfile?.businessAddress?.trim() && (
                <p>{businessProfile.businessAddress.trim()}</p>
              )}
              {(businessProfile?.businessPhone?.trim() ||
                businessProfile?.businessEmail?.trim()) && (
                <p className="font-mono">
                  {[
                    businessProfile?.businessPhone?.trim(),
                    businessProfile?.businessEmail?.trim(),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
              {businessProfile?.binOrTin?.trim() && (
                <p className="font-mono">
                  {t.binTinShort}: {businessProfile.binOrTin.trim()}
                </p>
              )}
            </div>
          ) : templateStyle !== 'compact' ? (
            <p className="text-xs text-slate-500 mt-1">
              {t.invoiceSubtitleFallback}
            </p>
          ) : null}
        </div>
        <div className="text-right">
          <p className="font-mono text-sm font-semibold text-slate-900">
            {invoice.invoiceNumber}
          </p>
          <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {issueDate.toLocaleDateString('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
            })}
            {templateStyle === 'detailed' &&
              ` · ${t.dueLabel} ${dueDate.toLocaleDateString('en-GB', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              })}`}
          </p>
          <div className="inline-flex items-center gap-1.5 mt-2 text-xs font-medium">
            {invoice.paid ? (
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <CheckCircle2 size={14} /> {t.paid}
                {invoice.paymentMethod ? ` · ${invoice.paymentMethod.toUpperCase()}` : ''}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-amber-700">
                <Clock size={14} /> {t.unpaid}
              </span>
            )}
          </div>
        </div>
      </div>

      <div>
        <p className="text-xs font-medium text-slate-500">{t.customer}</p>
        <p className="text-sm font-semibold text-slate-900 mt-0.5">
          {invoice.customerName}
        </p>
        {invoice.customerPhone && (
          <p className="text-xs text-slate-500 font-mono mt-0.5">
            {invoice.customerPhone}
          </p>
        )}
        {resolvedCustomerEmail && (
          <p className="text-xs text-slate-500 mt-0.5">
            {resolvedCustomerEmail}
          </p>
        )}
        {showAddress && invoice.customerAddress && (
          <p className="text-xs text-slate-600 mt-0.5">
            {invoice.customerAddress}
          </p>
        )}
      </div>

      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
            <th className="py-2 font-medium">{t.items}</th>
            <th className="py-2 font-medium text-right">{t.quantity}</th>
            <th className="py-2 font-medium text-right">{t.unitPrice}</th>
            <th className="py-2 font-medium text-right">{t.total}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {invoice.items.map((line, i) => (
            <tr key={i}>
              <td className={templateStyle === 'compact' ? 'py-2' : 'py-3'}>
                <p className="font-medium text-slate-900">{line.name}</p>
                <p className="text-xs text-slate-500 font-mono">{line.sku}</p>
              </td>
              <td className="py-2 text-right font-mono tabular-nums text-slate-700">
                {line.quantity}
              </td>
              <td className="py-2 text-right font-mono tabular-nums text-slate-700">
                {formatBDT(line.price)}
              </td>
              <td className="py-2 text-right font-mono tabular-nums font-medium text-slate-900">
                {formatBDT(line.quantity * line.price)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex justify-end pt-4 border-t border-slate-200">
        <div className="w-64 space-y-1.5 text-sm">
          <div className="flex justify-between text-slate-600">
            <span>{t.subtotal}</span>
            <span className="font-mono tabular-nums">{formatBDT(invoice.subtotal)}</span>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>
              {taxLabel} ({invoice.vatRate}%)
            </span>
            <span className="font-mono tabular-nums">{formatBDT(invoice.vat)}</span>
          </div>
          <div className="flex justify-between font-semibold text-slate-900 text-base pt-2 border-t border-slate-200">
            <span>{t.total}</span>
            <span className="font-mono tabular-nums">{formatBDT(invoice.total)}</span>
          </div>
          <div className="flex justify-between"><span>{locale === 'bn' ? 'বকেয়া' : 'Balance due'}</span><span>{formatBDT(due(invoice))}</span></div>
        </div>
      </div>

      {(businessProfile?.bkashNumber?.trim() ||
        businessProfile?.nagadNumber?.trim() ||
        businessProfile?.invoiceFooterNote?.trim() ||
        templateStyle === 'detailed') && (
        <div className="pt-4 border-t border-slate-100 text-xs text-slate-500 space-y-1">
          {templateStyle === 'detailed' && (
            <p className="font-mono">
              {formatMsg(t.paymentTermsLine, { days: termsDays })}
            </p>
          )}
          {(businessProfile?.bkashNumber?.trim() ||
            businessProfile?.nagadNumber?.trim()) && (
            <p className="font-mono">
              {[
                businessProfile?.bkashNumber?.trim()
                  ? `bKash: ${businessProfile.bkashNumber.trim()}`
                  : '',
                businessProfile?.nagadNumber?.trim()
                  ? `Nagad: ${businessProfile.nagadNumber.trim()}`
                  : '',
              ]
                .filter(Boolean)
                .join('  |  ')}
            </p>
          )}
          {businessProfile?.invoiceFooterNote?.trim() && (
            <p>{businessProfile.invoiceFooterNote.trim()}</p>
          )}
        </div>
      )}
    </div>
  );
};
