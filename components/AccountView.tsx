import React, { useEffect, useRef, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  Layers,
  LogOut,
  Palette,
  Smartphone,
  UserCheck,
} from 'lucide-react';
import type {
  BrandAccent,
  BusinessType,
  CreditNote,
  Customer,
  InventoryItem,
  Invoice,
  InvoiceTemplateStyle,
  Locale,
  Payment,
  UserBusinessProfile,
} from '../types';
import { TRANSLATIONS } from '../i18n';
import { DEFAULT_VAT_RATE } from '../domain/invoiceMath.ts';
import { ACCENT_THEMES, getAccentTheme } from '../services/theme';
import {
  SHONCHOY_SUBSCRIPTION_RECEIVE_NUMBER,
  subscriptionPayInstructions,
} from '../services/subscriptionBilling';
import { isWorkspaceScreensEnabled } from '../services/workspaceLaunch';
import { auth } from '../services/firebase';

const BUSINESS_TYPES: BusinessType[] = [
  'Retail',
  'Wholesale',
  'Grocery',
  'Distributor',
  'Services',
  'Other',
];

const BUSINESS_TYPE_LABEL_KEYS: Record<BusinessType, string> = {
  Retail: 'businessTypeRetail',
  Wholesale: 'businessTypeWholesale',
  Grocery: 'businessTypeGrocery',
  Distributor: 'businessTypeDistributor',
  Services: 'businessTypeServices',
  Other: 'businessTypeOther',
};

const ACCENT_LIST: BrandAccent[] = [
  'emerald',
  'blue',
  'indigo',
  'slate',
  'amber',
];

const ACCENT_LABEL_KEYS: Record<BrandAccent, string> = {
  emerald: 'accentEmerald',
  blue: 'accentBlue',
  indigo: 'accentIndigo',
  slate: 'accentSlate',
  amber: 'accentAmber',
};

interface AccountViewProps {
  locale: Locale;
  profile: UserBusinessProfile | null;
  items: InventoryItem[];
  customers: Customer[];
  invoices: Invoice[];
  payments: Payment[];
  creditNotes?: CreditNote[];
  onUpdateProfile: (
    updates: Partial<
      Omit<UserBusinessProfile, 'uid' | 'email' | 'role' | 'createdAt' | 'updatedAt'>
    >
  ) => Promise<void>;
  onOpenWorkspace: () => void;
  onSignOut: () => Promise<void>;
}

export const AccountView: React.FC<AccountViewProps> = ({
  locale,
  profile,
  items,
  customers,
  invoices,
  payments,
  creditNotes = [],
  onUpdateProfile,
  onOpenWorkspace,
  onSignOut,
}) => {
  const t = TRANSLATIONS[locale];
  const theme = getAccentTheme(profile?.brandAccent);

  // Company / Business Information state
  const [businessName, setBusinessName] = useState(profile?.businessName || '');
  const [businessType, setBusinessType] = useState<BusinessType>(
    profile?.businessType || 'Retail'
  );
  const [businessPhone, setBusinessPhone] = useState(profile?.businessPhone || '');
  const [businessEmail, setBusinessEmail] = useState(profile?.businessEmail || '');
  const [businessAddress, setBusinessAddress] = useState(
    profile?.businessAddress || ''
  );
  const [binOrTin, setBinOrTin] = useState(profile?.binOrTin || '');

  // Invoicing & Payment Preferences state
  const [invoicePrefix, setInvoicePrefix] = useState(
    profile?.invoicePrefix || 'INV-2026'
  );
  const [defaultVatRate, setDefaultVatRate] = useState(
    profile?.defaultVatRate ?? DEFAULT_VAT_RATE
  );
  const [taxLabel, setTaxLabel] = useState(profile?.taxLabel || 'VAT');
  const [paymentTermsDays, setPaymentTermsDays] = useState(
    profile?.paymentTermsDays ?? 7
  );
  const [bkashNumber, setBkashNumber] = useState(profile?.bkashNumber || '');
  const [nagadNumber, setNagadNumber] = useState(profile?.nagadNumber || '');
  const [invoiceFooterNote, setInvoiceFooterNote] = useState(
    profile?.invoiceFooterNote || t.defaultInvoiceFooterNote
  );

  // Brand & Layout Customization + Workspace links
  const [brandAccent, setBrandAccent] = useState<BrandAccent>(
    profile?.brandAccent || 'emerald'
  );
  const [invoiceTemplateStyle, setInvoiceTemplateStyle] =
    useState<InvoiceTemplateStyle>(profile?.invoiceTemplateStyle || 'classic');
  const [showCustomerAddressOnInvoice, setShowCustomerAddressOnInvoice] =
    useState<boolean>(profile?.showCustomerAddressOnInvoice ?? true);
  const [linkedSpreadsheetId, setLinkedSpreadsheetId] = useState(
    profile?.linkedSpreadsheetId || ''
  );
  const [driveFolderId, setDriveFolderId] = useState(
    profile?.driveFolderId || ''
  );
  const [workspaceScreensEnabled, setWorkspaceScreensEnabled] = useState(
    isWorkspaceScreensEnabled(profile)
  );

  // Account settings state
  const [displayName, setDisplayName] = useState(profile?.displayName || '');

  const [savingSection, setSavingSection] = useState<
    'business' | 'invoicing' | 'customization' | 'account' | 'workspace' | null
  >(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [restoringBackup, setRestoringBackup] = useState(false);
  const restoreFileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!profile) return;
    setBusinessName(profile.businessName);
    setBusinessType(profile.businessType);
    setBusinessPhone(profile.businessPhone);
    setBusinessEmail(profile.businessEmail);
    setBusinessAddress(profile.businessAddress);
    setBinOrTin(profile.binOrTin);
    setInvoicePrefix(profile.invoicePrefix);
    setDefaultVatRate(profile.defaultVatRate);
    setTaxLabel(profile.taxLabel);
    setPaymentTermsDays(profile.paymentTermsDays);
    setBkashNumber(profile.bkashNumber);
    setNagadNumber(profile.nagadNumber);
    setInvoiceFooterNote(profile.invoiceFooterNote);
    setBrandAccent(profile.brandAccent);
    setInvoiceTemplateStyle(profile.invoiceTemplateStyle);
    setShowCustomerAddressOnInvoice(profile.showCustomerAddressOnInvoice);
    setLinkedSpreadsheetId(profile.linkedSpreadsheetId);
    setDriveFolderId(profile.driveFolderId);
    setWorkspaceScreensEnabled(isWorkspaceScreensEnabled(profile));
    setDisplayName(profile.displayName);
  }, [profile]);

  const showSaved = () => {
    setFeedback(t.savedSuccessfully);
    window.setTimeout(() => {
      setFeedback((prev) => (prev === t.savedSuccessfully ? '' : prev));
    }, 3500);
  };

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    setSavingSection('business');
    try {
      await onUpdateProfile({
        businessName: businessName.trim(),
        businessType,
        businessPhone: businessPhone.trim(),
        businessEmail: businessEmail.trim(),
        businessAddress: businessAddress.trim(),
        binOrTin: binOrTin.trim(),
        onboardingCompleted: true,
      });
      showSaved();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t.failedSaveBusiness
      );
    } finally {
      setSavingSection(null);
    }
  };

  const handleSaveInvoicing = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    const safePrefix = invoicePrefix.trim();
    if (!safePrefix) {
      setError(t.invoicePrefixRequired);
      return;
    }
    setSavingSection('invoicing');
    try {
      await onUpdateProfile({
        invoicePrefix: safePrefix,
        defaultVatRate: Math.min(100, Math.max(0, Number(defaultVatRate) || 0)),
        taxLabel: taxLabel.trim() || 'VAT',
        paymentTermsDays: Math.min(
          365,
          Math.max(0, Math.trunc(Number(paymentTermsDays) || 0))
        ),
        bkashNumber: bkashNumber.trim(),
        nagadNumber: nagadNumber.trim(),
        invoiceFooterNote: invoiceFooterNote.trim(),
        onboardingCompleted: true,
      });
      showSaved();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t.failedSaveInvoicing
      );
    } finally {
      setSavingSection(null);
    }
  };

  const handleSaveCustomization = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    const cleanSheet = linkedSpreadsheetId.trim();
    const cleanFolder = driveFolderId.trim();
    if (cleanSheet && !/^[a-zA-Z0-9_-]+$/.test(cleanSheet)) {
      setError(t.invalidSheetId);
      return;
    }
    if (cleanFolder && !/^[a-zA-Z0-9_-]+$/.test(cleanFolder)) {
      setError(t.invalidFolderId);
      return;
    }
    setSavingSection('customization');
    try {
      await onUpdateProfile({
        brandAccent,
        invoiceTemplateStyle,
        showCustomerAddressOnInvoice,
        linkedSpreadsheetId: cleanSheet,
        driveFolderId: cleanFolder,
      });
      showSaved();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t.failedSaveCustomization
      );
    } finally {
      setSavingSection(null);
    }
  };

  const handleSaveWorkspaceLaunch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    setSavingSection('workspace');
    try {
      await onUpdateProfile({
        workspaceScreensEnabled,
      });
      showSaved();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to save Workspace launch setting.'
      );
    } finally {
      setSavingSection(null);
    }
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    if (!displayName.trim()) {
      setError(t.displayNameRequired);
      return;
    }
    setSavingSection('account');
    try {
      await onUpdateProfile({
        displayName: displayName.trim(),
      });
      showSaved();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t.failedUpdateAccount
      );
    } finally {
      setSavingSection(null);
    }
  };

  const handleExportBackup = () => {
    const payload = {
      version: 2 as const,
      exportedAt: new Date().toISOString(),
      businessProfile: profile,
      summary: {
        itemsCount: items.length,
        customersCount: customers.length,
        invoicesCount: invoices.length,
        paymentsCount: payments.length,
        creditNotesCount: creditNotes.length,
      },
      items,
      customers,
      invoices,
      payments,
      creditNotes,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.download = `shonchoy-backup-${dateStamp}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };


  const handleRestoreBackup = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setError('');
    setFeedback('');
    if (file.size > 4 * 1024 * 1024) {
      setError(
        locale === 'bn'
          ? 'ব্যাকআপ ফাইল ৪ MB-এর বেশি। ছোট JSON ব্যাকআপ নির্বাচন করুন।'
          : 'Backup file exceeds 4 MB. Choose a smaller JSON backup.'
      );
      return;
    }

    setRestoringBackup(true);
    try {
      const raw: unknown = JSON.parse(await file.text());
      if (!raw || typeof raw !== 'object') {
        throw new Error('Choose a valid Shonchoy JSON backup.');
      }
      const backup = raw as {
        version?: unknown;
        businessProfile?: { uid?: unknown };
        items?: unknown[];
        customers?: unknown[];
        invoices?: unknown[];
        payments?: unknown[];
        creditNotes?: unknown[];
      };
      if (backup.version !== 2) {
        throw new Error('Choose a Shonchoy version 2 JSON backup.');
      }
      const user = auth.currentUser;
      if (!user) throw new Error('Please sign in again.');
      if (backup.businessProfile?.uid !== user.uid) {
        throw new Error('This backup belongs to a different shop/account.');
      }
      if (
        !Array.isArray(backup.items) ||
        !Array.isArray(backup.customers) ||
        !Array.isArray(backup.invoices) ||
        !Array.isArray(backup.payments) ||
        !Array.isArray(backup.creditNotes)
      ) {
        throw new Error('This backup is incomplete or not a full ledger backup.');
      }

      const counts = `${backup.items.length} items, ${backup.customers.length} customers, ${backup.invoices.length} invoices, ${backup.payments.length} receipts`;
      const message =
        locale === 'bn'
          ? `এই ব্যাকআপে ${counts} আছে। সম্পূর্ণ হিসাব শুধু একই অ্যাকাউন্টের খালি দোকানে ফেরানো যাবে। বর্তমান রেকর্ড মুছে বা ওভাররাইট হবে না। চালিয়ে যাবেন?`
          : `This backup contains ${counts}. A full restore only works in the empty shop for the same account. Existing records are not deleted or overwritten. Continue?`;
      if (!window.confirm(message)) return;

      const response = await fetch('/api/v1/restore', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await user.getIdToken()}`,
        },
        body: JSON.stringify(raw),
      });
      const result = (await response.json().catch(() => ({}))) as {
        restored?: boolean;
        error?: string;
      };
      if (!response.ok) {
        throw new Error(result.error || 'Restore failed.');
      }
      setFeedback(
        result.restored
          ? locale === 'bn'
            ? 'ব্যাকআপ থেকে হিসাব ফেরানো হয়েছে।'
            : 'Ledger restored from backup.'
          : locale === 'bn'
            ? 'এই ব্যাকআপটি আগেই ফেরানো হয়েছে।'
            : 'This backup was already restored.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setRestoringBackup(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {feedback && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm rounded-lg flex items-center gap-2">
          <CheckCircle2 size={16} className="shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg">
          {error}
        </div>
      )}

      {/* Company & Business Information */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
          <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
            <Building2 size={18} />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {t.businessInfo}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{t.businessInfoDesc}</p>
          </div>
        </div>

        <form onSubmit={handleSaveBusiness} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5" htmlFor="account-business-name">
                {t.businessName}
              </label>
              <input
                id="account-business-name"
                type="text"
                maxLength={160}
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder={t.businessNamePlaceholder}
                className={`w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none ${theme.ringFocus}`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5" htmlFor="account-business-type">
                {t.businessType}
              </label>
              <select
                id="account-business-type"
                value={businessType}
                onChange={(e) => setBusinessType(e.target.value as BusinessType)}
                className={`w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none ${theme.ringFocus}`}
              >
                {BUSINESS_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t[BUSINESS_TYPE_LABEL_KEYS[type]]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.businessPhone}
              </label>
              <input
                type="text"
                maxLength={40}
                value={businessPhone}
                onChange={(e) => setBusinessPhone(e.target.value)}
                placeholder="+880 17XX-XXXXXX"
                className={`w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none ${theme.ringFocus}`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.businessEmail}
              </label>
              <input
                type="email"
                maxLength={254}
                value={businessEmail}
                onChange={(e) => setBusinessEmail(e.target.value)}
                placeholder="billing@yourstore.com"
                className={`w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none ${theme.ringFocus}`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.businessAddress}
              </label>
              <input
                type="text"
                maxLength={300}
                value={businessAddress}
                onChange={(e) => setBusinessAddress(e.target.value)}
                placeholder={t.addressPlaceholder}
                className={`w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none ${theme.ringFocus}`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.binOrTin}
              </label>
              <input
                type="text"
                maxLength={64}
                value={binOrTin}
                onChange={(e) => setBinOrTin(e.target.value)}
                placeholder={t.binPlaceholder}
                className={`w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none ${theme.ringFocus}`}
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={savingSection === 'business'}
              className={`px-4 py-2 text-xs font-medium text-white rounded-lg disabled:opacity-50 ${theme.primaryBg} ${theme.primaryHover}`}
            >
              {savingSection === 'business' ? t.saving : t.saveChanges}
            </button>
          </div>
        </form>
      </section>

      {/* Workspace launch gate (E3): off by default; keep code, opt in here */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
          <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
            <Layers size={18} />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {t.workspace}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Off for launch. Enable only when this shop needs Docs, Drive,
              Gmail, Calendar, or Tasks.
            </p>
          </div>
        </div>
        <form onSubmit={handleSaveWorkspaceLaunch} className="mt-5 space-y-4">
          <label className="flex items-start gap-2.5 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={workspaceScreensEnabled}
              onChange={(e) => setWorkspaceScreensEnabled(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-slate-900"
            />
            <span>
              Enable {t.workspace} screens for this shop
              <span className="block font-normal text-slate-500 mt-0.5">
                When off, the nav hub and Workspace consent actions stay hidden.
              </span>
            </span>
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onOpenWorkspace}
              disabled={!workspaceScreensEnabled}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white"
            >
              <Layers size={13} /> {t.openWorkspaceHub}
            </button>
            <button
              type="submit"
              disabled={savingSection === 'workspace'}
              className={`px-4 py-2 text-xs font-medium text-white rounded-lg disabled:opacity-50 ${theme.primaryBg} ${theme.primaryHover}`}
            >
              {savingSection === 'workspace' ? t.saving : t.saveChanges}
            </button>
          </div>
        </form>
      </section>

      {/* Brand & Invoice Customization + Workspace Links */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
              <Palette size={18} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {t.brandCustomization}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {t.brandCustomizationDesc}
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSaveCustomization} className="mt-5 space-y-5">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-2">
              {t.brandAccentLabel}
            </label>
            <div className="flex flex-wrap gap-2">
              {ACCENT_LIST.map((accentKey) => {
                const option = ACCENT_THEMES[accentKey];
                const selected = brandAccent === accentKey;
                return (
                  <button
                    key={accentKey}
                    type="button"
                    onClick={() => setBrandAccent(accentKey)}
                    className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                      selected
                        ? `${option.softBg} ${option.softText} ${option.softBorder}`
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-sm inline-flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: option.swatchHex }}
                    >
                      {selected && <Check size={10} />}
                    </span>
                    <span>{t[ACCENT_LABEL_KEYS[accentKey]]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-2">
                {t.invoiceTemplateLabel}
              </label>
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'classic', label: t.templateClassic },
                    { id: 'compact', label: t.templateCompact },
                    { id: 'detailed', label: t.templateDetailed },
                  ] as { id: InvoiceTemplateStyle; label: string }[]
                ).map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setInvoiceTemplateStyle(tpl.id)}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                      invoiceTemplateStyle === tpl.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer pt-5">
              <input
                type="checkbox"
                checked={showCustomerAddressOnInvoice}
                onChange={(e) =>
                  setShowCustomerAddressOnInvoice(e.target.checked)
                }
                className="rounded border-slate-300 text-slate-900"
              />
              <span>{t.showCustomerAddress}</span>
            </label>
          </div>

          {workspaceScreensEnabled && (
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div>
              <h3 className="text-xs font-semibold text-slate-800">
                {t.workspaceLinksTitle}
              </h3>
              <p className="text-[11px] text-slate-500">
                {t.workspaceLinksDesc}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {t.linkedSheetIdLabel}
                </label>
                <input
                  type="text"
                  maxLength={128}
                  value={linkedSpreadsheetId}
                  onChange={(e) => setLinkedSpreadsheetId(e.target.value)}
                  placeholder={t.optionalSheetIdPlaceholder}
                  className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono focus:outline-none ${theme.ringFocus}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {t.driveFolderIdLabel}
                </label>
                <input
                  type="text"
                  maxLength={128}
                  value={driveFolderId}
                  onChange={(e) => setDriveFolderId(e.target.value)}
                  placeholder={t.optionalDriveFolderIdPlaceholder}
                  className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono focus:outline-none ${theme.ringFocus}`}
                />
              </div>
            </div>
          </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={savingSection === 'customization'}
              className={`px-4 py-2 text-xs font-medium text-white rounded-lg disabled:opacity-50 ${theme.primaryBg} ${theme.primaryHover}`}
            >
              {savingSection === 'customization' ? t.saving : t.saveChanges}
            </button>
          </div>
        </form>
      </section>

      {/* Invoicing & Payment Preferences */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
          <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
            <FileSpreadsheet size={18} />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {t.invoicingDefaults}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {t.invoicingDefaultsDesc}
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveInvoicing} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.invoicePrefix}
              </label>
              <input
                type="text"
                required
                maxLength={24}
                value={invoicePrefix}
                onChange={(e) => setInvoicePrefix(e.target.value)}
                placeholder="INV-2026"
                className={`w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono uppercase focus:outline-none ${theme.ringFocus}`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.taxLabelField}
              </label>
              <input
                type="text"
                required
                maxLength={24}
                value={taxLabel}
                onChange={(e) => setTaxLabel(e.target.value)}
                placeholder={t.taxLabelPlaceholder}
                className={`w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none ${theme.ringFocus}`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5" htmlFor="account-vat-rate">
                {t.defaultVatRate}
              </label>
              <input
                id="account-vat-rate"
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={defaultVatRate}
                onChange={(e) => setDefaultVatRate(Number(e.target.value))}
                className={`w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums focus:outline-none ${theme.ringFocus}`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5" htmlFor="account-payment-terms">
                {t.paymentTermsDays}
              </label>
              <input
                id="account-payment-terms"
                type="number"
                min={0}
                max={365}
                value={paymentTermsDays}
                onChange={(e) => setPaymentTermsDays(Number(e.target.value))}
                className={`w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums focus:outline-none ${theme.ringFocus}`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.bkashMerchant}
              </label>
              <input
                type="text"
                maxLength={40}
                value={bkashNumber}
                onChange={(e) => setBkashNumber(e.target.value)}
                placeholder="+880 17XX-XXXXXX"
                className={`w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none ${theme.ringFocus}`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.nagadMerchant}
              </label>
              <input
                type="text"
                maxLength={40}
                value={nagadNumber}
                onChange={(e) => setNagadNumber(e.target.value)}
                placeholder="+880 18XX-XXXXXX"
                className={`w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none ${theme.ringFocus}`}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              {t.invoiceFooterNote}
            </label>
            <textarea
              rows={2}
              maxLength={300}
              value={invoiceFooterNote}
              onChange={(e) => setInvoiceFooterNote(e.target.value)}
              placeholder={t.defaultInvoiceFooterNote}
              className={`w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none ${theme.ringFocus} resize-none`}
            />
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={savingSection === 'invoicing'}
              className={`px-4 py-2 text-xs font-medium text-white rounded-lg disabled:opacity-50 ${theme.primaryBg} ${theme.primaryHover}`}
            >
              {savingSection === 'invoicing' ? t.saving : t.saveChanges}
            </button>
          </div>
        </form>
      </section>

      {/* Shonchoy subscription (manual interim billing — A6) */}
      <section
        className="bg-white border border-slate-200 rounded-xl p-6"
        lang="en"
        aria-labelledby="shonchoy-subscription-heading"
      >
        <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
          <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
            <Smartphone size={18} />
          </div>
          <div>
            <h2
              id="shonchoy-subscription-heading"
              className="text-base font-semibold text-slate-900"
            >
              Shonchoy subscription
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              How to pay for Shonchoy (manual bKash / Nagad — no in-app checkout).
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-3 text-sm text-slate-700">
          <p>{subscriptionPayInstructions()}</p>
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900">
            bKash / Nagad receive number:{' '}
            <span className="font-semibold tracking-wide">
              {SHONCHOY_SUBSCRIPTION_RECEIVE_NUMBER}
            </span>
          </p>
          <p className="text-xs text-slate-500">
            Shop merchant wallet fields above are for your customers paying you —
            not for Shonchoy subscription.
          </p>
        </div>
      </section>

      {/* Account & Backup Management */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
          <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
            <UserCheck size={18} />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {t.accountSettings}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {t.accountSettingsDesc}
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveAccount} className="mt-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1.5" htmlFor="account-owner-name">
                {t.ownerDisplayName}
              </label>
              <input
                id="account-owner-name"
                type="text"
                required
                maxLength={160}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className={`w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none ${theme.ringFocus}`}
              />
            </div>

            <div className="flex sm:justify-end">
              <button
                type="submit"
                disabled={savingSection === 'account'}
                className={`w-full sm:w-auto px-4 py-2 text-xs font-medium text-white rounded-lg disabled:opacity-50 ${theme.primaryBg} ${theme.primaryHover}`}
              >
                {savingSection === 'account' ? t.saving : t.saveChanges}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs">
            <div>
              <span className="text-slate-500 block">{t.signedInEmail}</span>
              <span className="font-mono text-slate-900 font-medium mt-0.5 block truncate">
                {profile?.email || '—'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">{t.accountRole}</span>
              <span className="text-slate-900 font-medium mt-0.5 block capitalize">
                {profile?.role && profile.role !== 'owner' ? profile.role : t.roleOwner}
              </span>
            </div>
          </div>
        </form>

        {payments.some((payment) => payment.needsReview) && (
          <p role="status" className="mt-6 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {locale === 'bn'
              ? 'কিছু পেমেন্ট যাচাই করা দরকার। হিসাব যাচাইয়ের জন্য JSON নামাতে পারবেন, তবে এই ফাইল থেকে পুরো হিসাব ফেরানো যাবে না।'
              : 'Some payments need review. You can download this JSON for review, but it cannot be used to restore the full ledger.'}
          </p>
        )}
        <div className="mt-6 pt-5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
          >
            <Download size={14} /> {t.exportBackup}
          </button>

          <input
            ref={restoreFileInput}
            type="file"
            accept="application/json,.json"
            onChange={handleRestoreBackup}
            disabled={restoringBackup}
            className="hidden"
            aria-label={locale === 'bn' ? 'JSON ব্যাকআপ ফাইল নির্বাচন করুন' : 'Choose JSON backup file'}
          />
          <button
            type="button"
            onClick={() => restoreFileInput.current?.click()}
            disabled={restoringBackup}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50"
          >
            <Upload size={14} /> {restoringBackup ? (locale === 'bn' ? 'ফেরানো হচ্ছে…' : 'Restoring…') : (locale === 'bn' ? 'JSON ব্যাকআপ ফেরান' : 'Restore JSON backup')}
          </button>

          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50"
          >
            <LogOut size={14} /> {t.signOut}
          </button>
        </div>

        <nav
          aria-label="Legal drafts"
          className="mt-5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600"
          lang="en"
        >
          <a
            href="/privacy"
            className="font-medium text-slate-700 underline-offset-2 hover:underline"
          >
            Privacy Policy (draft)
          </a>
          <span aria-hidden="true">·</span>
          <a
            href="/terms"
            className="font-medium text-slate-700 underline-offset-2 hover:underline"
          >
            Terms of Service (draft)
          </a>
          <span className="basis-full text-slate-500">
            Draft pages pending Fahad approval — not published legal finality.
          </span>
        </nav>
      </section>
    </div>
  );
};
