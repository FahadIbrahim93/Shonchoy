import React from 'react';
import { ArrowLeft } from 'lucide-react';

export interface LegalSection {
  heading: string;
  paragraphs: string[];
}

interface LegalDocumentPageProps {
  title: string;
  lastUpdatedLabel: string;
  sections: LegalSection[];
}

/**
 * Shared shell for public legal drafts. Copy is English-only here so Bangla
 * ownership stays with the separate E1 track; do not treat these pages as
 * published final legal text until Fahad approves.
 */
export const LegalDocumentPage: React.FC<LegalDocumentPageProps> = ({
  title,
  lastUpdatedLabel,
  sections,
}) => {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900" lang="en">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <a
            href="/"
            className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-slate-700 hover:text-slate-900"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Back to Shonchoy
          </a>
          <span className="text-sm font-bold tracking-tight text-slate-900">
            Shonchoy
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
        <div
          role="status"
          className="mb-6 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
        >
          <p className="font-semibold">
            DRAFT — pending Fahad approval (not published legal finality)
          </p>
          <p className="mt-1 leading-relaxed">
            This page is a placeholder draft for internal review. It is not
            final legal advice, does not bind Hope Theory Labs or shop owners
            yet, and must not be presented as an approved privacy policy or
            terms of service until Fahad explicitly approves replacement copy.
          </p>
        </div>

        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          {title}
        </h1>
        <p className="mt-2 text-sm text-slate-600">{lastUpdatedLabel}</p>

        <div className="mt-8 space-y-8">
          {sections.map((section) => (
            <section key={section.heading} className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-900">
                {section.heading}
              </h2>
              {section.paragraphs.map((paragraph, index) => (
                <p
                  key={`${section.heading}-${index}`}
                  className="text-sm leading-relaxed text-slate-700"
                >
                  {paragraph}
                </p>
              ))}
            </section>
          ))}
        </div>

        <nav
          aria-label="Legal pages"
          className="mt-10 flex flex-wrap gap-4 border-t border-slate-200 pt-6 text-sm"
        >
          <a
            href="/privacy"
            className="font-medium text-emerald-800 underline-offset-2 hover:underline"
          >
            Privacy Policy (draft)
          </a>
          <a
            href="/terms"
            className="font-medium text-emerald-800 underline-offset-2 hover:underline"
          >
            Terms of Service (draft)
          </a>
        </nav>
      </main>

      <footer className="border-t border-slate-200 py-6 text-center text-sm text-slate-600">
        by Hope Theory Labs · legal drafts await Fahad approval
      </footer>
    </div>
  );
};
