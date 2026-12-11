import React from 'react';
import { LegalDocumentPage } from './LegalDocumentPage';
import { privacyPolicy } from './legalContent';

export const PrivacyPolicyPage: React.FC = () => <LegalDocumentPage document={privacyPolicy} />;
