import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolvePublicPath } from '../services/publicPath.ts';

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

test('App mounts draft legal pages for public routes without touching i18n', () => {
  const app = readFileSync(join(root, 'App.tsx'), 'utf8');
  assert.match(app, /PrivacyPolicyPage/);
  assert.match(app, /TermsOfServicePage/);
  assert.match(app, /resolvePublicPath/);

  const privacy = readFileSync(
    join(root, 'components/legal/PrivacyPolicyPage.tsx'),
    'utf8'
  );
  const terms = readFileSync(
    join(root, 'components/legal/TermsOfServicePage.tsx'),
    'utf8'
  );
  const shell = readFileSync(
    join(root, 'components/legal/LegalDocumentPage.tsx'),
    'utf8'
  );
  for (const source of [privacy, terms, shell]) {
    assert.match(source, /Fahad approval/);
    assert.match(source, /not published legal finality|DRAFT/i);
    assert.doesNotMatch(source, /TRANSLATIONS|i18n/);
  }

  const authGate = readFileSync(join(root, 'components/AuthGate.tsx'), 'utf8');
  assert.match(authGate, /href="\/privacy"/);
  assert.match(authGate, /href="\/terms"/);

  const account = readFileSync(join(root, 'components/AccountView.tsx'), 'utf8');
  assert.match(account, /href="\/privacy"/);
  assert.match(account, /href="\/terms"/);
});
