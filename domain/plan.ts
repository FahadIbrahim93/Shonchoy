/**
 * Shonchoy subscription state (F5/F6).
 *
 * The plan document is written by Hope Theory Labs (Admin SDK or the Firebase
 * console) at `users/{uid}/plan/current`. The browser may read it but never
 * write it. This module is pure so the server guard, the client banner and the
 * unit tests all agree on one rule set.
 *
 * A6 launch rules: 7-day free trial, 7-day grace after a failed/expired
 * payment, then view-only until payment restores access. Data is never
 * deleted, and export/read paths are always allowed.
 */

export type PlanState = 'trial' | 'active' | 'grace' | 'readOnly' | 'unset';

export type PlanRecord = {
  state?: string;
  trialEndsAt?: string | null;
  paidThrough?: string | null;
  graceEndsAt?: string | null;
  note?: string;
};

export type PlanAccess = {
  state: PlanState;
  writeAllowed: boolean;
  /** End of the current paid/trial/grace window, when one exists. */
  until: string | null;
  /** Whole days remaining in that window, rounded up; null when open-ended. */
  daysLeft: number | null;
};

export const TRIAL_DAYS = 7;
export const GRACE_DAYS = 7;
export const PLAN_DOC_ID = 'current';

const DAY_MS = 86_400_000;

export function planDocPath(uid: string): string {
  return `users/${uid}/plan/${PLAN_DOC_ID}`;
}

function parseTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function daysUntil(until: number, now: number): number {
  return Math.max(0, Math.ceil((until - now) / DAY_MS));
}

export function resolvePlanAccess(
  record: PlanRecord | null | undefined,
  now: Date = new Date()
): PlanAccess {
  const at = now.getTime();
  const trialEndsAt = parseTime(record?.trialEndsAt);
  const paidThrough = parseTime(record?.paidThrough);
  const explicitGrace = parseTime(record?.graceEndsAt);

  // Grace is explicit, or derived 7 days after the paid-through date so an
  // owner is never cut off the moment a manual payment is a few days late.
  const derivedGrace = paidThrough === null ? null : paidThrough + GRACE_DAYS * DAY_MS;
  const graceCandidates = [explicitGrace, derivedGrace].filter(
    (value): value is number => value !== null
  );
  const graceEndsAt = graceCandidates.length ? Math.max(...graceCandidates) : null;

  // An explicit hard lock always wins, even if a date is still in the future.
  if (record?.state === 'readOnly') {
    return { state: 'readOnly', writeAllowed: false, until: null, daysLeft: null };
  }

  if (paidThrough !== null && paidThrough > at) {
    return {
      state: 'active',
      writeAllowed: true,
      until: new Date(paidThrough).toISOString(),
      daysLeft: daysUntil(paidThrough, at),
    };
  }

  if (graceEndsAt !== null && graceEndsAt > at) {
    return {
      state: 'grace',
      writeAllowed: true,
      until: new Date(graceEndsAt).toISOString(),
      daysLeft: daysUntil(graceEndsAt, at),
    };
  }

  if (trialEndsAt !== null && trialEndsAt > at) {
    return {
      state: 'trial',
      writeAllowed: true,
      until: new Date(trialEndsAt).toISOString(),
      daysLeft: daysUntil(trialEndsAt, at),
    };
  }

  // Any plan clock that has run out means view-only. This is the only path
  // that takes an owner out of the till, and it never hides their records.
  if (paidThrough !== null || trialEndsAt !== null || explicitGrace !== null) {
    return { state: 'readOnly', writeAllowed: false, until: null, daysLeft: null };
  }

  // Open-ended admin grants. `active` is a comped/lifetime plan; `trial` with
  // no date is a running trial that has not been scheduled yet.
  if (record?.state === 'active') {
    return { state: 'active', writeAllowed: true, until: null, daysLeft: null };
  }
  if (record?.state === 'trial') {
    return { state: 'trial', writeAllowed: true, until: null, daysLeft: null };
  }
  if (record?.state === 'grace') {
    return { state: 'grace', writeAllowed: true, until: null, daysLeft: null };
  }

  // No plan document at all: the pilot shop is grandfathered so nothing stops
  // working before Hope Theory Labs writes its first plan. Documented in
  // docs/BILLING_ENTITLEMENT.md.
  return { state: 'unset', writeAllowed: true, until: null, daysLeft: null };
}
