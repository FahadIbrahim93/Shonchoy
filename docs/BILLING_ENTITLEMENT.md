# Subscription state and view-only enforcement (F5/F6)

**Scope:** launch billing is manual bKash/Nagad collection at ৳500/month or ৳5,000/year. This document covers the *state* of a shop's subscription and what the product lets that shop do. It does not add a payment gateway, an invoice for the subscription, or automatic activation.

**Status:** implemented on the working branch, not merged, not deployed. Nothing here changes a hosted project by itself.

## Where the state lives

One Admin-written document per owner:

```
users/{uid}/plan/current
```

| Field | Type | Meaning |
| --- | --- | --- |
| `state` | `trial` \| `active` \| `grace` \| `readOnly` | Optional override. `readOnly` is a hard lock. `active` with no dates is an open-ended (comped) grant. |
| `trialEndsAt` | Timestamp | End of the free trial. A6 decision: 7 days. |
| `paidThrough` | Timestamp | Last day covered by a received payment. |
| `graceEndsAt` | Timestamp | Optional explicit grace end. Defaults to `paidThrough + 7 days`. |
| `note` | string | Free-text admin note (TrxID, who approved it). Never shown to the owner. |

Rules: the owner may `get` their plan; `list`, create, update and delete are denied. Only the Admin SDK or the Firebase console can write it. A client can never extend its own trial or mark itself paid.

## Resolved states

`domain/plan.ts#resolvePlanAccess` is the single rule set used by the server guard, the client fetch and the unit tests.

| Resolved state | When | Writes | Banner |
| --- | --- | --- | --- |
| `readOnly` | `state: 'readOnly'`, or every clock has expired | blocked | amber alert |
| `active` | `paidThrough` in the future, or open-ended `state: 'active'` | allowed | none |
| `grace` | inside `graceEndsAt` (explicit or `paidThrough + 7 days`) | allowed | sky notice |
| `trial` | `trialEndsAt` in the future, or open-ended `state: 'trial'` | allowed | sky notice |
| `unset` | no plan document at all | allowed | none |

Timestamps are evaluated in UTC; the banner converts the remaining window to whole days (rounded up).

## What is enforced

| Path | View-only behaviour |
| --- | --- |
| Sales, payments, cancel/credit note, stock adjust, item create/archive, customer archive | **403** `shonchoy/plan-read-only` from `createPlanGuard` before the handler and before the rate limiter |
| Reading any ledger data (Firestore listeners) | allowed |
| Ledger export / backup | allowed |
| Restore | allowed — recovery must never be held hostage by billing |
| `GET /api/v1/plan` | allowed; returns `{ state, writeAllowed, until, daysLeft, trialDays, graceDays }` |
| AI advisor | off at launch; not part of this gate |

If the plan lookup itself fails (Firestore outage), the guard **fails open** and logs `plan-lookup-unavailable`. This matches the sale/payment rate-limiter policy: the till must not stop because billing state could not be read. A brief outage can therefore let a lapsed shop record a sale; that is a deliberate availability trade-off, not a silent failure.

## Pilot caveat: no plan document means writable

Shops created before Hope Theory Labs writes their first plan document resolve to `unset` and keep full access. This is intentional so the synthetic pilot and Fahad's own testing are not locked out. It also means billing is not enforced until the first plan is written.

Operating rule for launch: on onboarding, write the plan document in the same session as the shop is set up. For the first shops, set `trialEndsAt` (7 days) or `paidThrough` from the subscription sheet.

Console example (Firestore → `users/{uid}/plan/current`):

```json
{
  "state": "active",
  "paidThrough": "<Timestamp: 2027-01-31T00:00:00Z>",
  "note": "bKash TrxID XXXXX, approved by Fahad"
}
```

## Not in this change

- No plan expiry emails or reminders (F4 drafts only).
- No subscription invoice/receipt generation.
- No payment-gateway activation (POST-3).
- No automatic write from a Vercel cron or webhook.
- Ownership change, refunds and plan transfer stay manual and outside the app.

## Tests

| Test | Covers |
| --- | --- |
| `tests/plan-entitlement.test.mjs` | trial, active, derived/explicit grace, expired → read-only, hard lock, open-ended grants, unknown states |
| `tests/plan-guard.test.mjs` | allow, 403 mapping and headers, hard lock, fail-open on store error, timestamp normalisation |
| `tests/rules-deny.integration.mjs` | owner can read the plan; client create/update/delete denied (emulator, CI) |

`npm run verify` runs the unit files. The rules case runs in the fresh-emulator CI job.

Local verification of this change (fresh loopback emulator v1.19.8, Temurin JRE 21 downloaded to `/tmp` because the VM has no system Java): `test-firestore-ci.sh` **20/20** across 10 files, `rules-deny.integration.mjs` **3/3** including the plan-read/client-write-denied case, and `test-auth-ci.sh` **1/1** — a valid sale still passes the new guard while missing/forged tokens stay 401/403. CI on the exact pushed commit is the release evidence.
