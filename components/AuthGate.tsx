import React, { useState } from 'react';
import { Globe, LogIn } from 'lucide-react';
import { signInWithPopup } from 'firebase/auth';
import type { Locale } from '../types';
import { TRANSLATIONS } from '../i18n';
import { auth, googleAuthProvider } from '../services/firebase';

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
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.authErrorDefault);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between p-6">
      <div className="flex items-center justify-between max-w-4xl w-full mx-auto">
        <span className="text-lg font-bold tracking-tight text-slate-900">
          {t.brand}
        </span>

        <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg">
          <Globe size={13} className="text-slate-400 ml-2 mr-1" />
          <button
            type="button"
            onClick={() => onChangeLocale('en')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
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
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
              locale === 'bn'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            বাংলা
          </button>
        </div>
      </div>

      <div className="max-w-md w-full mx-auto bg-white border border-slate-200 rounded-xl p-8 space-y-6">
        <div className="space-y-2">
          <h1 className="text-xl font-bold text-slate-900">{t.authTitle}</h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            {t.authSubtitle}
          </p>
        </div>

        {error && (
          <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={handleSignIn}
          disabled={submitting}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50 transition-colors"
        >
          <LogIn size={16} />
          <span>{submitting ? t.authSigningIn : t.signInWithGoogle}</span>
        </button>
      </div>

      <div className="text-center text-xs text-slate-400">
        {t.brand} · Invoice, Inventory & bKash/Nagad Ledger
      </div>
    </div>
  );
};
