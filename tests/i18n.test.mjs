import test from 'node:test';
import assert from 'node:assert/strict';
import { TRANSLATIONS } from '../i18n.ts';

function extractPlaceholders(value) {
  return [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
}

test('en and bn dictionaries have identical keys and matching placeholders', () => {
  const enKeys = Object.keys(TRANSLATIONS.en).sort();
  const bnKeys = Object.keys(TRANSLATIONS.bn).sort();

  const missingInBn = enKeys.filter((k) => !Object.hasOwn(TRANSLATIONS.bn, k));
  const extraInBn = bnKeys.filter((k) => !Object.hasOwn(TRANSLATIONS.en, k));

  assert.deepEqual(missingInBn, [], `Keys missing in bn: ${missingInBn.join(', ')}`);
  assert.deepEqual(extraInBn, [], `Extra keys in bn not in en: ${extraInBn.join(', ')}`);
  assert.deepEqual(bnKeys, enKeys);

  for (const key of enKeys) {
    const enVal = TRANSLATIONS.en[key];
    const bnVal = TRANSLATIONS.bn[key];
    assert.equal(typeof enVal, 'string', `en.${key} must be a string`);
    assert.equal(typeof bnVal, 'string', `bn.${key} must be a string`);
    assert.ok(enVal.trim().length > 0, `en.${key} must not be empty`);
    assert.ok(bnVal.trim().length > 0, `bn.${key} must not be empty`);
    assert.deepEqual(
      extractPlaceholders(bnVal),
      extractPlaceholders(enVal),
      `Placeholder mismatch for key "${key}"`
    );
  }
});
