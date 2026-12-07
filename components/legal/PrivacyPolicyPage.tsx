import React from 'react';
import { LegalDocumentPage } from './LegalDocumentPage';

const SECTIONS = [
  {
    heading: 'Who this draft is for',
    paragraphs: [
      '[DRAFT — Fahad final legal OK required] Shonchoy is a shop ledger product operated by Hope Theory Labs. This draft reflects Hope Theory launch decisions (A6, 7 Dec 2026) for review. It is not published legal finality until Fahad approves final wording.',
    ],
  },
  {
    heading: 'Data we expect to hold',
    paragraphs: [
      '[DRAFT — Fahad final legal OK required] Account identity from Google sign-in (such as name, email, and Google user id), business profile fields you enter, customer and inventory records, invoices, payments, credit notes, and backup exports you create.',
      '[DRAFT — Fahad final legal OK required] Technical logs needed to run the service (for example request timing, error diagnostics, and rate-limit counters) may also be stored. Exact retention periods remain subject to Fahad’s final legal wording.',
    ],
  },
  {
    heading: 'Where data is processed',
    paragraphs: [
      '[DRAFT — Fahad final legal OK required] Application hosting is expected on Vercel. Authentication and Firestore data are expected on Google Firebase. Additional processors are not claimed here until named in an approved policy.',
    ],
  },
  {
    heading: 'How we use data',
    paragraphs: [
      '[DRAFT — Fahad final legal OK required] Data is used to provide the ledger product to the signed-in shop owner, keep books consistent, support backups and restore, and operate security controls. Hope Theory Labs does not sell shop or customer data.',
    ],
  },
  {
    heading: 'Sharing',
    paragraphs: [
      '[DRAFT — Fahad final legal OK required] Data may be processed by infrastructure providers named above solely to run Shonchoy. Optional Google Workspace features are hidden at launch and are not offered as a launch feature; if enabled later, content an owner chooses may sync into that owner’s Google account under Google’s terms.',
      '[DRAFT — Fahad final legal OK required] We do not sell personal data. Legal disclosure may occur only if required by applicable law and after the process Fahad adopts in the approved policy.',
    ],
  },
  {
    heading: 'Export and deletion',
    paragraphs: [
      '[DRAFT — Fahad final legal OK required] Owners can export a backup from Account settings in the product. Deletion, account closure, and any residual retention window still need Fahad’s final legal wording before this draft becomes binding.',
    ],
  },
  {
    heading: 'Support and privacy contact',
    paragraphs: [
      '[DRAFT — Fahad final legal OK required] For privacy questions and product support, contact Hope Theory Labs at hopetheorylabs@gmail.com or phone 01718463471. These channels come from Hope Theory A6 launch decisions; Fahad’s final legal OK is still required before treating this page as published policy.',
    ],
  },
  {
    heading: 'Changes',
    paragraphs: [
      '[DRAFT — Fahad final legal OK required] When an approved policy is published, material changes should be dated on this page. Until Fahad’s final legal OK, this URL remains a non-binding draft.',
    ],
  },
];

export const PrivacyPolicyPage: React.FC = () => (
  <LegalDocumentPage
    title="Privacy Policy"
    lastUpdatedLabel="Draft status: pending Fahad final legal OK · A6 contact/trial decisions reflected 7 Dec 2026"
    sections={SECTIONS}
  />
);
