import React, { useState } from 'react';
import { Building2 } from 'lucide-react';
import type {
  BusinessType,
  Locale,
  UserBusinessProfile,
} from '../types';
import { TRANSLATIONS } from '../i18n';
import { DEFAULT_VAT_RATE } from '../domain/invoiceMath.ts';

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

interface BusinessOnboardingModalProps {
  locale: Locale;
  profile: UserBusinessProfile;
  onSave: (
    updates: Partial<
      Omit<UserBusinessProfile, 'uid' | 'email' | 'role' | 'createdAt' | 'updatedAt'>
    >
  ) => Promise<void>;
}

export const BusinessOnboardingModal: React.FC<BusinessOnboardingModalProps> = ({
  locale,
  profile,
  onSave,
}) => {
  const t = TRANSLATIONS[locale];
  const [displayName, setDisplayName] = useState(profile.displayName || '');
  const [businessName, setBusinessName] = useState(profile.businessName || '');
  const [businessType, setBusinessType] = useState<BusinessType>(
    profile.businessType || 'Retail'
  );
  const [businessPhone, setBusinessPhone] = useState(profile.businessPhone || '');
  const [businessAddress, setBusinessAddress] = useState(
    profile.businessAddress || ''
  );
  const [invoicePrefix, setInvoicePrefix] = useState(
    profile.invoicePrefix || 'INV-2026'
  );
  const [defaultVatRate, setDefaultVatRate] = useState(
    profile.defaultVatRate ?? DEFAULT_VAT_RATE
  );
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!businessName.trim()) {
      setError(t.businessNameRequired);
      return;
    }
    setSubmitting(true);
    try {
      await onSave({
        displayName: displayName.trim() || profile.displayName,
        businessName: businessName.trim(),
        businessType,
        businessPhone: businessPhone.trim(),
        businessAddress: businessAddress.trim(),
        invoicePrefix: invoicePrefix.trim() || 'INV-2026',
        defaultVatRate: Math.min(100, Math.max(0, Number(defaultVatRate) || 0)),
        onboardingCompleted: true,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t.failedSaveBusiness
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSkip = async () => {
    setError('');
    setSubmitting(true);
    try {
      await onSave({
        onboardingCompleted: true,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t.unableToContinue
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[92vh] overflow-y-auto shadow-xl"
      >
        <div className="px-6 py-5 border-b border-slate-200 flex items-start gap-3">
          <div className="p-2.5 bg-emerald-50 text-emerald-700 rounded-lg shrink-0">
            <Building2 size={20} />
          </div>
          <div>
            <h2 id="onboarding-title" className="text-lg font-semibold text-slate-900">
              {t.businessOnboardingTitle}
            </h2>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              {t.businessOnboardingDesc}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="onboarding-owner-name" className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.ownerDisplayName}
              </label>
              <input id="onboarding-owner-name"
                type="text"
                maxLength={160}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={t.ownerNamePlaceholder}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label htmlFor="onboarding-business-name" className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.businessName} *
              </label>
              <input id="onboarding-business-name"
                type="text"
                required
                maxLength={160}
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder={t.onboardingBusinessNamePlaceholder}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="onboarding-business-type" className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.businessType}
              </label>
              <select id="onboarding-business-type"
                value={businessType}
                onChange={(e) => setBusinessType(e.target.value as BusinessType)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-emerald-600"
              >
                {BUSINESS_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t[BUSINESS_TYPE_LABEL_KEYS[type]]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="onboarding-business-phone" className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.businessPhone}
              </label>
              <input id="onboarding-business-phone"
                type="text"
                maxLength={40}
                value={businessPhone}
                onChange={(e) => setBusinessPhone(e.target.value)}
                placeholder="+880 17XX-XXXXXX"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div>
            <label htmlFor="onboarding-business-address" className="block text-xs font-medium text-slate-600 mb-1.5">
              {t.businessAddress}
            </label>
            <input id="onboarding-business-address"
              type="text"
              maxLength={300}
              value={businessAddress}
              onChange={(e) => setBusinessAddress(e.target.value)}
              placeholder={t.addressPlaceholder}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="onboarding-invoice-prefix" className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.invoicePrefix}
              </label>
              <input id="onboarding-invoice-prefix"
                type="text"
                maxLength={24}
                value={invoicePrefix}
                onChange={(e) => setInvoicePrefix(e.target.value)}
                placeholder="INV-2026"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono uppercase focus:outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label htmlFor="onboarding-vat-rate" className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.defaultVatRate}
              </label>
              <input id="onboarding-vat-rate"
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={defaultVatRate}
                onChange={(e) => setDefaultVatRate(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              disabled={submitting}
              onClick={handleSkip}
              className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50"
            >
              {t.skipForNow}
            </button>

            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50"
            >
              {submitting ? t.saving : t.completeSetup}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
