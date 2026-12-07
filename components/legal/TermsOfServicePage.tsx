import React from 'react';
import { LegalDocumentPage } from './LegalDocumentPage';

const SECTIONS = [
  {
    heading: 'Agreement status',
    paragraphs: [
      '[PLACEHOLDER — Fahad approval required] These Terms of Service are a draft for Hope Theory Labs review. They do not create a contract, warranty, or enforceable subscription commitment until Fahad approves replacement text and authorizes publication.',
    ],
  },
  {
    heading: 'The service',
    paragraphs: [
      '[PLACEHOLDER — Fahad approval required] Shonchoy provides shop owners with tools to record sales, payments, stock, and related ledger activity. Features may change during pilot and launch. Availability of optional Workspace integrations is not guaranteed for launch.',
    ],
  },
  {
    heading: 'Accounts and acceptable use',
    paragraphs: [
      '[PLACEHOLDER — Fahad approval required] You must use a Google account you are authorized to use, keep credentials secure, and enter only data you have the right to store. Do not misuse the service, attempt unauthorized access, or upload unlawful content.',
    ],
  },
  {
    heading: 'Subscription pricing (draft commercial terms)',
    paragraphs: [
      '[PLACEHOLDER — Fahad approval required] Planned pricing for launch discussions is ৳500 per month or ৳5,000 per year, billed manually (for example bKash or Nagad) unless Fahad publishes a different schedule. Trial length, grace period, and read-only lockout rules remain open A6 decisions and are not final here.',
      '[PLACEHOLDER — Fahad approval required] Paying does not transfer ownership of the Shonchoy software. Shop ledger data remains the shop’s operational records subject to the approved privacy policy.',
    ],
  },
  {
    heading: 'Refunds (draft)',
    paragraphs: [
      '[PLACEHOLDER — Fahad approval required] Refund eligibility, windows, and method-specific rules are not approved yet. Do not promise refunds from this draft. Fahad must supply the refund paragraph that may appear in the published terms.',
    ],
  },
  {
    heading: 'Disclaimers',
    paragraphs: [
      '[PLACEHOLDER — Fahad approval required] The product is provided as a business tool. Hope Theory Labs does not claim tax, legal, or accounting advice through Shonchoy. Liability caps, governing law, and dispute process must be written by Fahad (optionally with counsel) before publication.',
    ],
  },
  {
    heading: 'Support contact',
    paragraphs: [
      '[PLACEHOLDER — Fahad approval required] Public support contact details are not published in this draft. Replace this paragraph with the approved channel before go-live.',
    ],
  },
  {
    heading: 'Changes',
    paragraphs: [
      '[PLACEHOLDER — Fahad approval required] Approved terms, when published, should state how updates are communicated. Until then, this URL remains a non-binding draft.',
    ],
  },
];

export const TermsOfServicePage: React.FC = () => (
  <LegalDocumentPage
    title="Terms of Service"
    lastUpdatedLabel="Draft status: not approved · last scaffolded for E2 review"
    sections={SECTIONS}
  />
);
