import React, { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { LEGAL_TEXT_IS_DRAFT, LEGAL_VERSION, initialLegalLocale, type LegalLocale } from '../../domain/legal';
import type { LegalDocument } from './legalContent';


const CHROME = {
  en: {
    back: 'Back to Shonchoy',
    draftTitle: 'Draft for legal review',
    draftBody:
      'This text is awaiting final legal approval and may change before launch. You will be asked to accept the final version.',
    version: 'Version',
    privacy: 'Privacy Policy',
    terms: 'Terms of Service',
    other: 'বাংলা',
    footer: 'Shonchoy by Hope Theory Labs',
  },
  bn: {
    back: 'সঞ্চয়ে ফিরে যান',
    draftTitle: 'আইনি পর্যালোচনার খসড়া',
    draftBody:
      'এই লেখা চূড়ান্ত আইনি অনুমোদনের অপেক্ষায় আছে এবং চালুর আগে বদলাতে পারে। চূড়ান্ত সংস্করণ আপনাকে মেনে নিতে বলা হবে।',
    version: 'সংস্করণ',
    privacy: 'গোপনীয়তা নীতি',
    terms: 'ব্যবহারের শর্তাবলী',
    other: 'English',
    footer: 'সঞ্চয় · Hope Theory Labs',
  },
} as const;

/** Shared shell for the public /privacy and /terms pages, in Bangla and English. */
export const LegalDocumentPage: React.FC<{ document: (locale: LegalLocale) => LegalDocument }> = ({
  document: build,
}) => {
  const [locale, setLocale] = useState<LegalLocale>(() =>
    initialLegalLocale(window.location.search, localStorage.getItem('shonchoy_locale'))
  );
  useEffect(() => {
    window.document.documentElement.lang = locale;
  }, [locale]);
  const doc = build(locale);
  const ui = CHROME[locale];
  const switchTo: LegalLocale = locale === 'bn' ? 'en' : 'bn';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900" lang={locale}>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <a
            href="/"
            className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-slate-700 hover:text-slate-900"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            {ui.back}
          </a>
          <button
            type="button"
            onClick={() => setLocale(switchTo)}
            lang={switchTo}
            className="min-h-11 rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            {ui.other}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
        {LEGAL_TEXT_IS_DRAFT && (
          <div
            role="note"
            className="mb-6 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
          >
            <p className="font-semibold">{ui.draftTitle}</p>
            <p className="mt-1 leading-relaxed">{ui.draftBody}</p>
          </div>
        )}

        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{doc.title}</h1>
        <p className="mt-2 text-sm text-slate-600">
          {ui.version}: {LEGAL_VERSION}
        </p>

        <div className="mt-8 space-y-8">
          {doc.sections.map((section) => (
            <section key={section.heading} className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-900">{section.heading}</h2>
              {section.paragraphs.map((paragraph, index) => (
                <p key={`${section.heading}-${index}`} className="text-sm leading-relaxed text-slate-700">
                  {paragraph}
                </p>
              ))}
            </section>
          ))}
        </div>

        <nav aria-label={ui.footer} className="mt-10 flex flex-wrap gap-4 border-t border-slate-200 pt-6 text-sm">
          <a href={`/privacy?lang=${locale}`} className="font-medium text-emerald-800 underline-offset-2 hover:underline">
            {ui.privacy}
          </a>
          <a href={`/terms?lang=${locale}`} className="font-medium text-emerald-800 underline-offset-2 hover:underline">
            {ui.terms}
          </a>
        </nav>
      </main>

      <footer className="border-t border-slate-200 py-6 text-center text-sm text-slate-600">{ui.footer}</footer>
    </div>
  );
};
