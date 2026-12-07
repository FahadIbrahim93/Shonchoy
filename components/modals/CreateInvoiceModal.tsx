import { due } from '../../services/invoiceBalance';
import { errorMessage } from '../../services/ledgerErrors';
import {
  invoiceFormAfterCreate,
  openInvoiceForm,
  type InvoiceFormSession,
} from '../../services/invoiceRequestId';
import React, { useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileText,
  HardDriveUpload,
  Mail,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Customer,
  InventoryItem,
  Invoice,
  InvoiceLineItem,
  Locale,
  PaymentMethod,
  UserBusinessProfile,
} from '../../types';
import { formatBDT, TRANSLATIONS } from '../../i18n';
import {
  connectWorkspaceSession,
  ensureWorkspaceSessionToken,
  subscribeWorkspaceToken,
} from '../../services/firebase';
import {
  buildInvoiceEmailDraft,
  sendInvoicePdfViaGmail,
} from '../../services/gmailInvoiceService';
import {
  createInvoicePdfAttachment,
  downloadInvoicePdf,
  hasNonAsciiInvoiceText,
  sanitizePdfFilename,
  triggerPdfBytesDownload,
} from '../../services/invoicePdf';
import { getAccentTheme } from '../../services/theme';
import {
  createCalendarEvent,
  createInvoiceGoogleDoc,
  ensureShonchoyDriveFolder,
  exportRichInvoicePdfViaDocs,
  uploadBinaryFileToDrive,
  WorkspaceApiError,
} from '../../services/workspaceApi';
import { GoogleSignInButton } from '../GoogleSignInButton';
import {
  WorkspaceConfirmModal,
  type WorkspaceConfirmRequest,
} from '../WorkspaceConfirmModal';


interface CreateInvoiceModalProps {
  locale: Locale;
  items: InventoryItem[];
  customers: Customer[];
  defaultVatRate?: number;
  taxLabel?: string;
  onClose: () => void;
  onSubmit: (payload: {
    customerId?: string;
    customerName: string;
    customerPhone?: string;
    customerEmail?: string;
    customerAddress?: string;
    items: InvoiceLineItem[];
    vatRate: number;
    paid: boolean;
    paymentMethod?: PaymentMethod;
    transactionId?: string;
    requestId?: string;
  }) => Promise<Invoice | void>;
  onCreatedAndOpen?: (invoice: Invoice) => void;
}

export const CreateInvoiceModal: React.FC<CreateInvoiceModalProps> = ({
  locale,
  items,
  customers,
  defaultVatRate,
  taxLabel,
  onClose,
  onSubmit,
  onCreatedAndOpen,
}) => {
  const t = TRANSLATIONS[locale];
  const resolvedTaxLabel = taxLabel?.trim() || t.vat;
  const availableItems = items.filter((it) => it.quantity > 0);
  const firstItem = availableItems[0];

  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [vatRate, setVatRate] = useState(defaultVatRate ?? 5);
  const [paid, setPaid] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('bkash');
  const [transactionId, setTransactionId] = useState('');
  const [openAfterSave, setOpenAfterSave] = useState(true);
  // Retries of this submission reuses the invoice it already created instead of
  // allocating a second number. A created invoice consumes the id, so the next
  // sale from this form is a new sale and not a replay of the previous one.
  const [session, setSession] = useState<InvoiceFormSession>(openInvoiceForm);
  const [lines, setLines] = useState<InvoiceLineItem[]>(
    firstItem
      ? [
          {
            itemId: firstItem.id,
            name: firstItem.name,
            sku: firstItem.sku,
            quantity: 1,
            price: firstItem.price,
          },
        ]
      : []
  );
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const subtotal = lines.reduce((sum, l) => sum + l.quantity * l.price, 0);
  const vat = Math.round(subtotal * (vatRate / 100) * 100) / 100;
  const total = Math.round((subtotal + vat) * 100) / 100;

  const handleLineItemChange = (index: number, itemId: string) => {
    const selected = items.find((it) => it.id === itemId);
    if (!selected) return;
    setLines((prev) =>
      prev.map((l, idx) =>
        idx === index
          ? {
              itemId: selected.id,
              name: selected.name,
              sku: selected.sku,
              quantity: Math.min(l.quantity, Math.max(1, selected.quantity)),
              price: selected.price,
            }
          : l
      )
    );
  };

  const handleQtyChange = (index: number, qty: number) => {
    setLines((prev) =>
      prev.map((l, idx) => (idx === index ? { ...l, quantity: Math.max(1, qty) } : l))
    );
  };

  const handleAddLine = () => {
    if (!firstItem) return;
    setLines((prev) => [
      ...prev,
      {
        itemId: firstItem.id,
        name: firstItem.name,
        sku: firstItem.sku,
        quantity: 1,
        price: firstItem.price,
      },
    ]);
  };

  const handleRemoveLine = (index: number) => {
    setLines((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleCustomerSelect = (customerId: string) => {
    setSelectedCustomerId(customerId);
    if (!customerId) {
      setCustomerName('');
      setCustomerPhone('');
      setCustomerEmail('');
      setCustomerAddress('');
      return;
    }
    const found = customers.find((c) => c.id === customerId);
    if (found) {
      setCustomerName(found.name);
      setCustomerPhone(found.phone);
      setCustomerEmail(found.email || '');
      setCustomerAddress(found.currentAddress);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!customerName.trim()) {
      setError('Customer name is required.');
      return;
    }
    if (lines.length === 0) {
      setError('Add at least one line item.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await onSubmit({
        customerId: selectedCustomerId || undefined,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim() || undefined,
        customerEmail: customerEmail.trim() || undefined,
        customerAddress: customerAddress.trim() || undefined,
        items: lines,
        vatRate,
        paid,
        paymentMethod: paid ? paymentMethod : undefined,
        transactionId: paid ? transactionId.trim() || undefined : undefined,
        requestId: session.requestId,
      });
      setSession(invoiceFormAfterCreate());
      onClose();
      if (openAfterSave && created && onCreatedAndOpen) {
        onCreatedAndOpen(created);
      }
    } catch (err) {
      setError(errorMessage(err, locale, 'Failed to create invoice.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 className="text-lg font-semibold text-slate-900">{t.createInvoice}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {error && (
            <div className="p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {error}
            </div>
          )}

          {customers.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.selectCustomer}
              </label>
              <select
                value={selectedCustomerId}
                onChange={(e) => handleCustomerSelect(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-emerald-600"
              >
                <option value="">{t.newCustomerOption}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.phone ? `(${c.phone})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.customer} *
              </label>
              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g. Karim Enterprise"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.phone}
              </label>
              <input
                type="text"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+880 17XX-XXXXXX"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.customerEmail}
              </label>
              <input
                type="email"
                maxLength={254}
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="billing@customer.com"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.address}
              </label>
              <input
                type="text"
                value={customerAddress}
                onChange={(e) => setCustomerAddress(e.target.value)}
                placeholder="e.g. House 14, Road 7, Banani, Dhaka"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-slate-600">{t.items}</label>
              <button
                type="button"
                onClick={handleAddLine}
                disabled={availableItems.length === 0}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:text-emerald-800 disabled:text-slate-400 whitespace-nowrap"
              >
                <Plus size={14} /> {t.addLineItem}
              </button>
            </div>

            {availableItems.length === 0 ? (
              <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-3">
                No inventory items with available stock. Add stock in Inventory first.
              </p>
            ) : (
              <div className="space-y-2.5">
                {lines.map((line, idx) => {
                  const inv = items.find((it) => it.id === line.itemId);
                  return (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-2 items-center border border-slate-200 rounded-lg p-2.5"
                    >
                      <div className="col-span-6">
                        <select
                          value={line.itemId}
                          onChange={(e) => handleLineItemChange(idx, e.target.value)}
                          className="w-full text-sm px-2.5 py-1.5 border border-slate-200 rounded-md bg-white focus:outline-none focus:border-emerald-600"
                        >
                          {availableItems.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.name} ({it.quantity} avail.)
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-span-2">
                        <input
                          type="number"
                          min={1}
                          max={inv?.quantity || 999}
                          value={line.quantity}
                          onChange={(e) => handleQtyChange(idx, Number(e.target.value))}
                          className="w-full text-sm px-2.5 py-1.5 border border-slate-200 rounded-md font-mono tabular-nums text-right focus:outline-none focus:border-emerald-600"
                        />
                      </div>
                      <div className="col-span-3 text-right font-mono tabular-nums text-sm text-slate-700">
                        {formatBDT(line.quantity * line.price)}
                      </div>
                      <div className="col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleRemoveLine(idx)}
                          disabled={lines.length === 1}
                          aria-label={t.delete}
                          className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-600">
                  {resolvedTaxLabel} (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={vatRate}
                  onChange={(e) =>
                    setVatRate(Math.min(100, Math.max(0, Number(e.target.value))))
                  }
                  className="w-20 px-2.5 py-1 text-sm border border-slate-200 rounded-md font-mono tabular-nums text-right"
                />
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={paid}
                  onChange={(e) => setPaid(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                />
                Mark invoice as paid immediately
              </label>

              {paid && (
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    className="px-2.5 py-1.5 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="bkash">bKash</option>
                    <option value="nagad">Nagad</option>
                    <option value="cash">Cash</option>
                  </select>
                  <input
                    type="text"
                    value={transactionId}
                    onChange={(e) => setTransactionId(e.target.value)}
                    placeholder="Txn ID (optional)"
                    className="px-2.5 py-1.5 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              )}
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>{t.subtotal}</span>
                <span className="font-mono tabular-nums">{formatBDT(subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>
                  {resolvedTaxLabel} ({vatRate}%)
                </span>
                <span className="font-mono tabular-nums">{formatBDT(vat)}</span>
              </div>
              <div className="flex justify-between font-semibold text-slate-900 pt-2 border-t border-slate-200">
                <span>{t.total}</span>
                <span className="font-mono tabular-nums text-base">{formatBDT(total)}</span>
              </div>
            </div>
          </div>

          {onCreatedAndOpen && (
            <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={openAfterSave}
                onChange={(e) => setOpenAfterSave(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
              />
              <span>{t.openAfterSaving}</span>
            </label>
          )}

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting || availableItems.length === 0}
              className="px-4 py-2 text-sm font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting ? '...' : t.createInvoice}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

