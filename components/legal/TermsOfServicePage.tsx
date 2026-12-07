import React from 'react';
import { SHONCHOY_SUBSCRIPTION_RECEIVE_NUMBER } from '../../services/subscriptionBilling';
import { LegalDocumentPage } from './LegalDocumentPage';

const SECTIONS = [
  {
    heading: 'Agreement status',
    paragraphs: [
      '[DRAFT — Fahad final legal OK required] These Terms of Service are a draft for Hope Theory Labs review. They reflect Hope Theory A6 launch decisions (7 Dec 2026) but do not create a contract, warranty, or enforceable subscription commitment until Fahad approves final legal text and authorizes publication.',
    ],
  },
  {
    heading: 'The service',
    paragraphs: [
      '[DRAFT — Fahad final legal OK required] Shonchoy provides shop owners with tools to record sales, payments, stock, and related ledger activity. Features may change during pilot and launch. Google Workspace screens are hidden at launch and are not part of the launch offer.',
    ],
  },
  {
    heading: 'Not open source',
    paragraphs: [
      '[DRAFT — Fahad final legal OK required] Shonchoy is not an open-source product. Hope Theory Labs does not grant an open-source license to the software, source code, or branding. Paying for a subscription does not transfer ownership of the Shonchoy software. Shop ledger data remains the shop’s operational records subject to the approved privacy policy.',
    ],
  },
  {
    heading: 'Accounts and acceptable use',
    paragraphs: [
      '[DRAFT — Fahad final legal OK required] You must use a Google account you are authorized to use, keep credentials secure, and enter only data you have the right to store. Do not misuse the service, attempt unauthorized access, or upload unlawful content.',
    ],
  },
  {
    heading: 'Trial, subscription, and access (A6)',
    paragraphs: [
      '[DRAFT — Fahad final legal OK required] Planned pricing for launch discussions is ৳500 per month or ৳5,000 per year, billed manually (for example bKash or Nagad) unless Fahad publishes a different schedule.',
      `[DRAFT — Fahad final legal OK required] Interim subscription receive number (Hope Theory A6, 7 Dec 2026): send bKash or Nagad payments to ${SHONCHOY_SUBSCRIPTION_RECEIVE_NUMBER} (same number for both for now). After payment, send the TrxID and shop name to hopetheorylabs@gmail.com or 01718463471. There is no automated payment gateway in the product yet.`,
      '[DRAFT — Fahad final legal OK required] Free trial: 7 days. After the trial ends without a paid subscription (or while unpaid), access becomes view-only: you can see existing/old data, but you cannot sell or add new ledger activity.',
      '[DRAFT — Fahad final legal OK required] Grace after payment fail: 7 days. After that unpaid/failed-payment state, the same view-only rule applies (see old data; cannot sell or add) until payment restores full access, subject to Fahad’s final legal wording.',
    ],
  },
  {
    heading: 'Refunds (draft)',
    paragraphs: [
      '[DRAFT — Fahad final legal OK required] Refund eligibility, windows, and method-specific rules are not approved yet. Do not promise refunds from this draft. Fahad must supply the refund paragraph that may appear in the published terms.',
    ],
  },
  {
    heading: 'Disclaimers',
    paragraphs: [
      '[DRAFT — Fahad final legal OK required] The product is provided as a business tool. Hope Theory Labs does not claim tax, legal, or accounting advice through Shonchoy. Liability caps, governing law, and dispute process must be written by Fahad (optionally with counsel) before publication.',
    ],
  },
  {
    heading: 'Support contact',
    paragraphs: [
      '[DRAFT — Fahad final legal OK required] Support contact for Hope Theory Labs: hopetheorylabs@gmail.com / phone 01718463471 (A6). Fahad’s final legal OK is still required before treating these terms as published.',
    ],
  },
  {
    heading: 'Changes',
    paragraphs: [
      '[DRAFT — Fahad final legal OK required] Approved terms, when published, should state how updates are communicated. Until Fahad’s final legal OK, this URL remains a non-binding draft.',
    ],
  },
];

export const TermsOfServicePage: React.FC = () => (
  <LegalDocumentPage
    title="Terms of Service"
    lastUpdatedLabel="Draft status: pending Fahad final legal OK · A6 trial/grace/view-only/OSS decisions reflected 7 Dec 2026"
    sections={SECTIONS}
  />
);
