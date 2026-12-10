import React from 'react';
import { TRANSLATIONS } from '../i18n';
import type { Locale } from '../types';
import { reportClientError } from '../services/errorReporting';

function getStoredLocale(): Locale {
  try {
    const saved = localStorage.getItem('shonchoy_locale');
    if (saved === 'bn' || saved === 'en') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'en';
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const t = TRANSLATIONS[getStoredLocale()];
    return {
      hasError: true,
      message: error?.message || t.unexpectedError,
    };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught error:', error, info);
    reportClientError(error, 'react');
  }

  override render() {
    if (this.state.hasError) {
      const t = TRANSLATIONS[getStoredLocale()];
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message) as { error?: string };
        if (parsed?.error) friendly = parsed.error;
      } catch {
        // Keep plain message
      }

      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h1 className="text-lg font-semibold text-slate-900">
              {t.somethingWentWrong}
            </h1>
            <p className="text-sm text-slate-600 break-words">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
            >
              {t.reloadApp}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
