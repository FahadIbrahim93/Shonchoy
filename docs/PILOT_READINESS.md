# Shonchoy pilot readiness

**Scope:** Bilingual invoicing, stock, and daily dues for one shop. Demo with synthetic records only. No payment-provider settlement, production readiness, or pilot acceptance is claimed.

| Gate | Required evidence |
| --- | --- |
| Payment balances | Synthetic BDT 1,000 invoice with BDT 400 recorded leaves BDT 600 due and does not show Paid. Record the remainder and confirm zero due. Retry the same payment and confirm no duplicate. Check the invoice, customer dues, payment list and dashboard agree. |
| Stock integrity | With synthetic stock, confirm simultaneous sales cannot sell more than is available; the accepted sale and remaining stock agree on both devices. |
| Clean onboarding and access | New shops start with empty books; sample records stay in a demo. Verify permissions with disposable shops and no real customer data. |
| Export, recovery and runtime | From a clean build, verify production start and record exact-commit checks. Reconcile invoice, payments, stock and day totals after restoring a synthetic backup. |

The first implementation task is the payment gate. At documentation review, no exact-head hosted workflow result was found for the inspected source revision. The gates above are acceptance criteria, not test results. Record build SHA and dated evidence before changing the pilot status.
