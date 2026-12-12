import React from 'react';
import { LegalDocumentPage } from './LegalDocumentPage';
import { termsOfService } from './legalContent';

export const TermsOfServicePage: React.FC = () => <LegalDocumentPage document={termsOfService} />;
