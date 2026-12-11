import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolvePublicPath } from '../services/publicPath.ts';
import {
  SHONCHOY_SUBSCRIPTION_RECEIVE_NUMBER,
  subscriptionPayInstructions,
} from '../services/subscriptionBilling.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('resolvePublicPath maps privacy and terms, else app', () => {
  assert.equal(resolvePublicPath('/privacy'), 'privacy');
  assert.equal(resolvePublicPath('/privacy/'), 'privacy');
  assert.equal(resolvePublicPath('/terms'), 'terms');
  assert.equal(resolvePublicPath('/terms/?x=1'), 'terms');
  assert.equal(resolvePublicPath('/'), 'app');
  assert.equal(resolvePublicPath('/account'), 'app');
  assert.equal(resolvePublicPath('/privacy-policy'), 'app');
});

test('App mounts the legal pages for public routes and gates the store on consent', () => {
  const app = readFileSync(join(root, 'App.tsx'), 'utf8');
  assert.match(app, /PrivacyPolicyPage/);
  assert.match(app, /TermsOfServicePage/);
  assert.match(app, /resolvePublicPath/);

  // Text and facts are tested in legal-consent.test.mjs; here only the wiring.
  const shell = readFileSync(join(root, 'components/legal/LegalDocumentPage.tsx'), 'utf8');
  assert.match(shell, /LEGAL_TEXT_IS_DRAFT/);
  assert.doesNotMatch(shell, /TRANSLATIONS|i18n/);
  for (const page of ['PrivacyPolicyPage', 'TermsOfServicePage']) {
    const source = readFileSync(join(root, `components/legal/${page}.tsx`), 'utf8');
    assert.match(source, /legalContent/);
  }
  assert.match(app, /<ConsentGate/);

  assert.equal(SHONCHOY_SUBSCRIPTION_RECEIVE_NUMBER, '01670944800');
  assert.match(subscriptionPayInstructions(), /01670944800/);
  assert.match(subscriptionPayInstructions(), /no in-app payment API/i);

  const billing = readFileSync(
    join(root, 'services/subscriptionBilling.ts'),
    'utf8'
  );
  assert.match(billing, /01670944800/);
  assert.match(billing, /no in-app payment API/i);

  const authGate = readFileSync(join(root, 'components/AuthGate.tsx'), 'utf8');
  assert.match(authGate, /href="\/privacy"/);
  assert.match(authGate, /href="\/terms"/);

  const account = readFileSync(join(root, 'components/AccountView.tsx'), 'utf8');
  assert.match(account, /href="\/privacy"/);
  assert.match(account, /href="\/terms"/);
  assert.match(account, /SHONCHOY_SUBSCRIPTION_RECEIVE_NUMBER/);
  assert.match(account, /subscriptionPayInstructions/);
  assert.match(account, /Shonchoy subscription/);
  assert.doesNotMatch(account, /TRANSLATIONS\[locale\]\.shonchoySubscription/);
});
