/**
 * Interim manual subscription billing (Hope Theory A6, 7 Dec 2026).
 * Personal bKash/Nagad receive number — not a payment-gateway integration.
 */
export const SHONCHOY_SUBSCRIPTION_RECEIVE_NUMBER = '01670944800';

export const SHONCHOY_SUBSCRIPTION_MONTHLY_BDT = 500;
export const SHONCHOY_SUBSCRIPTION_YEARLY_BDT = 5000;

/** English product copy: where shops send interim subscription payments. */
export function subscriptionPayInstructions(): string {
  return (
    `Pay Shonchoy by bKash or Nagad to ${SHONCHOY_SUBSCRIPTION_RECEIVE_NUMBER}` +
    ` (same number for both for now). Planned pricing is ৳${SHONCHOY_SUBSCRIPTION_MONTHLY_BDT}` +
    ` per month or ৳${SHONCHOY_SUBSCRIPTION_YEARLY_BDT} per year.` +
    ` After you pay, send the TrxID and your shop name to hopetheorylabs@gmail.com` +
    ` or 01718463471 so access can be marked paid. There is no in-app payment API yet.`
  );
}
