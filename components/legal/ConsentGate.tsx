import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Globe } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { Locale } from '../../types';
import { LEGAL_TEXT_IS_DRAFT, LEGAL_VERSION } from '../../domain/legal';
import { signOutWorkspace } from '../../services/firebase';
import { createConsentClient, gateStateAfterCheck, type GateState } from '../../services/legalConsent';
import { consentSummary } from './legalContent';

const COPY = {
  en: {
    title: 'Before you start',
    intro: 'Please read and accept how Shonchoy works with your shop’s data.',
    draft: 'These documents are drafts awaiting final legal approval. You will be asked again when they are final.',
    readTerms: 'Read the Terms of Service',
    readPrivacy: 'Read the Privacy Policy',
    agreeBefore: 'I have read and agree to the ',
    terms: 'Terms of Service',
    and: ' and the ',
    privacy: 'Privacy Policy',
    agreeAfter: '.',
    continue: 'Agree and continue',
    saving: 'Saving…',
    signOut: 'Sign out',
    checking: 'Checking your account…',
    unavailable: 'We could not reach Shonchoy. Check your internet connection and try again.',
    retry: 'Try again',
    outdated: 'The terms have been updated. Reload the page to read the new version.',
    reload: 'Reload',
    saveFailed: 'Your acceptance was not saved. Check your connection and try again.',
  },
  bn: {
    title: 'শুরু করার আগে',
    intro: 'সঞ্চয় আপনার দোকানের তথ্য কীভাবে রাখে তা পড়ে সম্মতি দিন।',
    draft: 'এই কাগজগুলো চূড়ান্ত আইনি অনুমোদনের অপেক্ষায় থাকা খসড়া। চূড়ান্ত হলে আবার সম্মতি চাওয়া হবে।',
    readTerms: 'ব্যবহারের শর্তাবলী পড়ুন',
    readPrivacy: 'গোপনীয়তা নীতি পড়ুন',
    agreeBefore: 'আমি ',
    terms: 'ব্যবহারের শর্তাবলী',
    and: ' ও ',
    privacy: 'গোপনীয়তা নীতি',
    agreeAfter: ' পড়েছি এবং মেনে নিচ্ছি।',
    continue: 'সম্মতি দিয়ে এগিয়ে যান',
    saving: 'সংরক্ষণ হচ্ছে…',
    signOut: 'সাইন আউট',
    checking: 'অ্যাকাউন্ট যাচাই হচ্ছে…',
    unavailable: 'সঞ্চয়ের সাথে সংযোগ করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।',
    retry: 'আবার চেষ্টা করুন',
    outdated: 'শর্তাবলী হালনাগাদ হয়েছে। নতুন সংস্করণ পড়তে পাতাটি রিলোড করুন।',
    reload: 'রিলোড করুন',
    saveFailed: 'আপনার সম্মতি সংরক্ষণ হয়নি। সংযোগ দেখে আবার চেষ্টা করুন।',
  },
} as const;

interface ConsentGateProps {
  user: User;
  locale: Locale;
  onChangeLocale: (next: Locale) => void;
  children: React.ReactNode;
}

/**
 * Shows the terms and privacy summary until the signed-in owner has accepted
 * the current LEGAL_VERSION. The acceptance is recorded by the server.
 */
export const ConsentGate: React.FC<ConsentGateProps> = ({ user, locale, onChangeLocale, children }) => {
  const client = useMemo(
    () =>
      createConsentClient({
        getIdToken: () => user.getIdToken(),
        storage: typeof window !== 'undefined' ? window.localStorage : null,
      }),
    [user]
  );
  const [state, setState] = useState<GateState>(() =>
    client.acceptedOnThisDevice(user.uid, LEGAL_VERSION) ? { kind: 'accepted' } : { kind: 'checking' }
  );
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const ui = COPY[locale];

  const check = useCallback(async () => {
    const cached = client.acceptedOnThisDevice(user.uid, LEGAL_VERSION);
    try {
      const status = await client.status(user.uid);
      return gateStateAfterCheck({ status }, LEGAL_VERSION, cached);
    } catch (error) {
      return gateStateAfterCheck({ error }, LEGAL_VERSION, cached);
    }
  }, [client, user.uid]);

  useEffect(() => {
    let active = true;
    // An owner who accepted on this device starts straight away; the server is
    // still asked so a newer version or a revoked record is picked up.
    check().then((next) => {
      if (active) setState((current) => (current.kind === 'accepted' && next.kind === 'unavailable' ? current : next));
    });
    return () => {
      active = false;
    };
  }, [check]);

  if (state.kind === 'accepted') return <>{children}</>;

  const handleAccept = async () => {
    setSaving(true);
    setSaveError(false);
    try {
      await client.accept(user.uid, LEGAL_VERSION, locale);
      setState({ kind: 'accepted' });
    } catch (error) {
      const next = gateStateAfterCheck({ error }, LEGAL_VERSION, false);
      if (next.kind === 'outdated') setState(next);
      else setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  const retry = async () => {
    setState({ kind: 'checking' });
    setState(await check());
  };

  const legalLink = (path: 'terms' | 'privacy', label: string) => (
    <a
      href={`/${path}?lang=${locale}`}
      target="_blank"
      rel="noopener"
      className="font-medium text-emerald-800 underline underline-offset-2"
    >
      {label}
    </a>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col gap-6 p-4 sm:p-6" lang={locale}>
      <div className="flex items-center justify-between max-w-4xl w-full mx-auto">
        <span className="text-lg font-bold tracking-tight text-slate-900">{locale === 'bn' ? 'সঞ্চয়' : 'Shonchoy'}</span>
        <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg">
          <Globe size={13} className="text-slate-400 ml-2 mr-1" aria-hidden="true" />
          {(['en', 'bn'] as const).map((option) => (
            <button
              key={option}
              type="button"
              lang={option}
              onClick={() => onChangeLocale(option)}
              aria-pressed={locale === option}
              className={`min-h-11 px-2.5 text-sm font-medium rounded-md transition-colors ${
                locale === option ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {option === 'en' ? 'English' : 'বাংলা'}
            </button>
          ))}
        </div>
      </div>

      <main className="max-w-lg w-full mx-auto bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-5">
        {state.kind === 'checking' && (
          <p aria-busy="true" className="text-sm text-slate-600">
            {ui.checking}
          </p>
        )}

        {state.kind === 'unavailable' && (
          <div className="space-y-4">
            <p role="alert" className="text-sm text-slate-700">
              {ui.unavailable}
            </p>
            <button
              type="button"
              onClick={retry}
              className="min-h-11 w-full rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white"
            >
              {ui.retry}
            </button>
          </div>
        )}

        {state.kind === 'outdated' && (
          <div className="space-y-4">
            <p role="alert" className="text-sm text-slate-700">
              {ui.outdated}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-11 w-full rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white"
            >
              {ui.reload}
            </button>
          </div>
        )}

        {state.kind === 'needs-acceptance' && (
          <form
            className="space-y-5"
            onSubmit={(event) => {
              event.preventDefault();
              if (checked && !saving) void handleAccept();
            }}
          >
            <div className="space-y-2">
              <h1 className="text-xl font-bold text-slate-900">{ui.title}</h1>
              <p className="text-sm text-slate-600 leading-relaxed">{ui.intro}</p>
            </div>

            <ul className="list-disc space-y-2 pl-5 text-sm text-slate-700">
              {consentSummary(locale).map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>

            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {legalLink('terms', ui.readTerms)}
              {legalLink('privacy', ui.readPrivacy)}
            </p>

            {LEGAL_TEXT_IS_DRAFT && (
              <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">{ui.draft}</p>
            )}

            <label className="flex items-start gap-3 text-sm text-slate-800">
              <input
                type="checkbox"
                checked={checked}
                onChange={(event) => setChecked(event.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-emerald-700"
              />
              <span>
                {ui.agreeBefore}
                {legalLink('terms', ui.terms)}
                {ui.and}
                {legalLink('privacy', ui.privacy)}
                {ui.agreeAfter}
              </span>
            </label>

            {saveError && (
              <p role="alert" className="text-sm text-red-700">
                {ui.saveFailed}
              </p>
            )}

            <button
              type="submit"
              disabled={!checked || saving}
              className="min-h-11 w-full rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? ui.saving : ui.continue}
            </button>
          </form>
        )}

        <button
          type="button"
          onClick={() => void signOutWorkspace()}
          className="min-h-11 w-full text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          {ui.signOut}
        </button>
      </main>
    </div>
  );
};
