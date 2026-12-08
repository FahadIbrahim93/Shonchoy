import React from 'react';
import type { PlanAccess } from '../domain/plan';
import { formatMsg, TRANSLATIONS } from '../i18n';
import type { Locale } from '../types';

type PlanBannerProps = {
  access: PlanAccess | null;
  locale: Locale;
  onOpenAccount: () => void;
};

/**
 * Shows the subscription clock for trial, grace and view-only shops. Active
 * and not-yet-scheduled pilot shops render nothing.
 */
export const PlanBanner: React.FC<PlanBannerProps> = ({
  access,
  locale,
  onOpenAccount,
}) => {
  if (!access || access.state === 'active' || access.state === 'unset') {
    return null;
  }
  const t = TRANSLATIONS[locale];
  const isReadOnly = access.state === 'readOnly';
  const title = isReadOnly
    ? t.planReadOnlyTitle
    : access.state === 'grace'
      ? t.planGraceTitle
      : t.planTrialTitle;
  const body = isReadOnly
    ? t.planReadOnlyBody
    : access.state === 'grace'
      ? formatMsg(t.planGraceBody, { days: access.daysLeft ?? 0 })
      : access.daysLeft === null
        ? t.planTrialBodyNoDate
        : formatMsg(t.planTrialBody, { days: access.daysLeft });

  return (
    <div
      role={isReadOnly ? 'alert' : 'status'}
      className={`mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3.5 text-sm ${
        isReadOnly
          ? 'border-amber-300 bg-amber-50 text-amber-900'
          : 'border-sky-200 bg-sky-50 text-sky-900'
      }`}
    >
      <p className="min-w-0">
        <span className="font-semibold">{title}.</span> {body}
      </p>
      <button
        type="button"
        onClick={onOpenAccount}
        className="min-h-11 shrink-0 rounded-md border border-current px-3 text-xs font-semibold"
      >
        {t.planCta}
      </button>
    </div>
  );
};
