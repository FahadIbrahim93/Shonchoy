import React, { useState } from 'react';
import { Globe } from 'lucide-react';
import type { Locale } from '../types';
import { TRANSLATIONS } from '../i18n';
import { signInWithGoogleWorkspace } from '../services/firebase';
import { GoogleSignInButton } from './GoogleSignInButton';

interface AuthGateProps {
  locale: Locale;
  onChangeLocale: (next: Locale) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  locale,
  onChangeLocale,
}) => {
  const t = TRANSLATIONS[locale];
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSignIn = async () => {
    setError('');
    setSubmitting(true);
    try {
      await signInWithGoogleWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.authErrorDefault);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between gap-6 p-4 sm:p-6">
      <div className="flex items-center justify-between max-w-4xl w-full mx-auto">
        <span className="text-lg font-bold tracking-tight text-slate-900">
          {t.brand}
        </span>

        <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg">
          <Globe size={13} className="text-slate-400 ml-2 mr-1" />
          <button
            type="button"
            onClick={() => onChangeLocale('en')}
            aria-pressed={locale === 'en'}
            className={`min-h-11 px-2.5 text-sm font-medium rounded-md transition-colors ${
              locale === 'en'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            English
          </button>
          <button
            type="button"
            onClick={() => onChangeLocale('bn')}
            aria-pressed={locale === 'bn'}
            className={`min-h-11 px-2.5 text-sm font-medium rounded-md transition-colors ${
              locale === 'bn'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            বাংলা
          </button>
        </div>
      </div>

      <div className="max-w-md w-full mx-auto bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6">
        <div className="space-y-2">
          <h1 className="text-xl font-bold text-slate-900">{t.authTitle}</h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            {t.authSubtitle}
          </p>
        </div>

        {error && (
          <div role="alert" className="p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
            {error}
          </div>
        )}

        <GoogleSignInButton
          fullWidth
          disabled={submitting}
          label={submitting ? t.authSigningIn : t.signInWithGoogle}
          onClick={handleSignIn}
        />
      </div>

      <footer className="text-center text-sm text-slate-600 space-y-2">
        <p lang="en">by Hope Theory Labs</p>
        <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
          <a
            href="/privacy"
            className="font-medium text-slate-700 underline-offset-2 hover:underline"
          >
            {locale === 'bn' ? 'গোপনীয়তা নীতি' : 'Privacy Policy'}
          </a>
          <span aria-hidden="true">·</span>
          <a
            href="/terms"
            className="font-medium text-slate-700 underline-offset-2 hover:underline"
          >
            {locale === 'bn' ? 'ব্যবহারের শর্তাবলী' : 'Terms of Service'}
          </a>
        </p>
      </footer>
    </div>
  );
};
