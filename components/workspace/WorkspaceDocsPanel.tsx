import React from 'react';
import { ExternalLink, FileText, Plus } from 'lucide-react';
import { formatBDT } from '../../i18n';
import { useWorkspace } from './WorkspaceContext';

export const WorkspaceDocsPanel: React.FC = () => {
  const {
    t,
    theme,
    summary,
    invoices,
    selectedDocInvoiceId,
    setSelectedDocInvoiceId,
    recentDocs,
    handleGenerateBusinessReportDoc,
    handleGenerateInvoiceDoc,
  } = useWorkspace();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
          <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
            <FileText size={18} />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {t.wsDocsReportTitle}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {t.wsDocsReportDesc}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-4">
          <div>
            <span className="text-slate-500 block">
              {t.totalRevenue}
            </span>
            <span className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5 block">
              {formatBDT(summary.totalRevenue)}
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">
              {t.unpaidDues}
            </span>
            <span className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5 block">
              {formatBDT(summary.unpaidAmount)} ({summary.unpaidCount})
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleGenerateBusinessReportDoc}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
        >
          <FileText size={14} /> {t.wsGenerateReportDoc}
        </button>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
          <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
            <FileText size={18} />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {t.wsDocsInvoiceTitle}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {t.wsDocsInvoiceDesc}
            </p>
          </div>
        </div>

        {invoices.length === 0 ? (
          <p className="text-xs text-slate-500">{t.noInvoices}</p>
        ) : (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5" htmlFor="ws-doc-invoice">
                {t.invoiceNo}
              </label>
              <select
                id="ws-doc-invoice"
                value={selectedDocInvoiceId}
                onChange={(e) =>
                  setSelectedDocInvoiceId(e.target.value)
                }
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {invoices.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoiceNumber} — {inv.customerName} (
                    {formatBDT(inv.total)})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleGenerateInvoiceDoc}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
            >
              <Plus size={14} /> {t.wsCreateInvoiceDoc}
            </button>
          </div>
        )}

        {recentDocs.length > 0 && (
          <div className="pt-4 border-t border-slate-100 space-y-2">
            <h4 className="text-xs font-semibold text-slate-700">
              Created Documents
            </h4>
            {recentDocs.map((d) => (
              <div
                key={d.documentId}
                className="flex items-center justify-between gap-2 text-xs py-1.5"
              >
                <span className="text-slate-800 truncate">
                  {d.title}
                </span>
                <a
                  href={d.documentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-slate-900 underline shrink-0"
                >
                  Open <ExternalLink size={12} />
                </a>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
