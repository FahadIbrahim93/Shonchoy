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


interface CustomerFormModalProps {
  locale: Locale;
  editingCustomer: Customer | null;
  onClose: () => void;
  onSubmit: (payload: {
    name: string;
    phone: string;
    email?: string;
    currentAddress: string;
    addressNote?: string;
  }) => Promise<void>;
}

export const CustomerFormModal: React.FC<CustomerFormModalProps> = ({
  locale,
  editingCustomer,
  onClose,
  onSubmit,
}) => {
  const t = TRANSLATIONS[locale];
  const [name, setName] = useState(editingCustomer?.name || '');
  const [phone, setPhone] = useState(editingCustomer?.phone || '');
  const [email, setEmail] = useState(editingCustomer?.email || '');
  const [currentAddress, setCurrentAddress] = useState(
    editingCustomer?.currentAddress || ''
  );
  const [addressNote, setAddressNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const addressChanged =
    editingCustomer &&
    currentAddress.trim().toLowerCase() !==
      editingCustomer.currentAddress.trim().toLowerCase();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Customer name is required.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        currentAddress: currentAddress.trim(),
        addressNote: addressNote.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save customer.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 className="text-lg font-semibold text-slate-900">
            {editingCustomer ? t.editCustomer : t.addCustomer}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t.customer} *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rahman General Store"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t.phone}
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+880 17XX-XXXXXX"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t.email}
              </label>
              <input
                type="email"
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="customer@example.com"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t.currentAddress}
            </label>
            <textarea
              rows={2}
              value={currentAddress}
              onChange={(e) => setCurrentAddress(e.target.value)}
              placeholder="e.g. House 14, Road 7, Banani Bazar, Dhaka"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 resize-none"
            />
            {editingCustomer && (
              <p className="text-xs text-slate-500 mt-1">{t.addressHistoryHint}</p>
            )}
          </div>

          {(!editingCustomer || addressChanged) && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Address Note (optional)
              </label>
              <input
                type="text"
                value={addressNote}
                onChange={(e) => setAddressNote(e.target.value)}
                placeholder="e.g. Main warehouse, Relocated branch"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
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
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting ? '...' : t.save}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
