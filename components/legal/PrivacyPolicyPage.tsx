import React from 'react';
import { LegalDocumentPage } from './LegalDocumentPage';

const SECTIONS = [
  {
    heading: 'Who this draft is for',
    paragraphs: [
      '[PLACEHOLDER — Fahad approval required] Shonchoy is a shop ledger product operated by Hope Theory Labs. This draft describes how account and shop data may be handled once an approved policy is published. Until then, treat every statement below as provisional.',
    ],
  },
  {
    heading: 'Data we expect to hold',
    paragraphs: [
      '[PLACEHOLDER — Fahad approval required] Account identity from Google sign-in (such as name, email, and Google user id), business profile fields you enter, customer and inventory records, invoices, payments, credit notes, and backup exports you create.',
      '[PLACEHOLDER — Fahad approval required] Technical logs needed to run the service (for example request timing, error diagnostics, and rate-limit counters) may also be stored. Exact retention periods are not final until Fahad approves them.',
    ],
  },
  {
    heading: 'Where data is processed',
    paragraphs: [
      '[PLACEHOLDER — Fahad approval required] Application hosting is expected on Vercel. Authentication and Firestore data are expected on Google Firebase. Do not assume any other processor is approved until named here after Fahad review.',
    ],
  },
  {
    heading: 'How we use data',
    paragraphs: [
      '[PLACEHOLDER — Fahad approval required] Data is used to provide the ledger product to the signed-in shop owner, keep books consistent, support backups and restore, and operate security controls. Hope Theory Labs does not sell shop or customer data.',
    ],
  },
  {
    heading: 'Sharing',
    paragraphs: [
      '[PLACEHOLDER — Fahad approval required] Data may be processed by infrastructure providers named above solely to run Shonchoy. Optional Google Workspace features, when an owner enables them, may sync content the owner chooses into that owner’s Google account under Google’s terms.',
      '[PLACEHOLDER — Fahad approval required] We do not sell personal data. Legal disclosure may occur only if required by applicable law and after whatever process Fahad adopts in the approved policy.',
    ],
  },
  {
    heading: 'Export and deletion',
    paragraphs: [
      '[PLACEHOLDER — Fahad approval required] Owners can export a backup from Account settings in the product. Deletion, account closure, and any residual retention window need Fahad-approved wording before this draft becomes binding.',
    ],
  },
  {
    heading: 'Support contact',
    paragraphs: [
      '[PLACEHOLDER — Fahad approval required] Public support contact details are not published in this draft. Replace this paragraph with the approved channel (email or other) before go-live.',
    ],
  },
  {
    heading: 'Changes',
    paragraphs: [
      '[PLACEHOLDER — Fahad approval required] When an approved policy is published, material changes should be dated on this page. Until Fahad approval, this URL remains a non-binding draft.',
    ],
  },
];

export const PrivacyPolicyPage: React.FC = () => (
  <LegalDocumentPage
    title="Privacy Policy"
    lastUpdatedLabel="Draft status: not approved · last scaffolded for E2 review"
    sections={SECTIONS}
  />
);
