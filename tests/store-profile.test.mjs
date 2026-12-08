import test from 'node:test';
import assert from 'node:assert/strict';
import {
  customerFromRecord,
  defaultUserProfileFields,
  mapUserProfileDoc,
  normalizeBrandAccent,
  normalizeBusinessType,
  normalizeCustomerEmail,
  normalizeInvoiceTemplate,
  safeInt,
  safeMoney,
  safeVatRate,
  sanitizeGoogleResourceId,
  sanitizeInvoicePrefix,
  sanitizeTaxLabel,
} from '../services/storeProfile.ts';

test('customerFromRecord maps fields and duck-types Firestore timestamps', () => {
  const stamp = { toDate: () => new Date('2026-02-03T04:05:06.000Z') };
  const customer = customerFromRecord('cust-9', {
    name: 'Karim',
    phone: '01800000000',
    email: '  karim@example.test  ',
    currentAddress: 'Mirpur',
    addressHistory: [
      { address: 'Old Road', recordedAt: '2026-01-01T00:00:00.000Z', note: 'moved' },
      { address: 'New Road' },
    ],
    createdAt: stamp,
    updatedAt: '2026-02-03T00:00:00.000Z',
  });
  assert.equal(customer.id, 'cust-9');
  assert.equal(customer.email, 'karim@example.test');
  assert.equal(customer.addressHistory.length, 2);
  assert.equal(customer.addressHistory[0].note, 'moved');
  assert.equal(customer.addressHistory[1].note, undefined);
  assert.equal(customer.createdAt, '2026-02-03T04:05:06.000Z');

  const bare = customerFromRecord('cust-10', {});
  assert.deepEqual(bare.addressHistory, []);
  assert.equal(bare.email, undefined);
});

test('safeMoney never returns zero or negative prices', () => {
  assert.equal(safeInt(3.9, 0, 10), 3);
  assert.equal(safeInt(Number.NaN, 2, 10), 2);
  assert.equal(safeMoney(12.345), 12.35);
  assert.equal(safeMoney(0), 0.01);
  assert.equal(safeMoney(-5), 0.01);
  assert.equal(safeMoney(Number.NaN), 0.01);
});

test('business type, accent and template normalizers fall back to defaults', () => {
  assert.equal(normalizeBusinessType('Grocery'), 'Grocery');
  assert.equal(normalizeBusinessType('bakery'), 'Retail');
  assert.equal(normalizeBrandAccent('amber'), 'amber');
  assert.equal(normalizeBrandAccent('purple'), 'emerald');
  assert.equal(normalizeInvoiceTemplate('compact'), 'compact');
  assert.equal(normalizeInvoiceTemplate(undefined), 'classic');
});

test('safeVatRate clamps to 0..100 and keeps two decimals', () => {
  assert.equal(safeVatRate('7.555'), 7.56);
  assert.equal(safeVatRate(-1), 0);
  assert.equal(safeVatRate(250), 100);
  assert.equal(safeVatRate('junk'), 5);
});

test('label and Drive id sanitizers trim and fall back safely', () => {
  assert.equal(sanitizeTaxLabel('  GST '), 'GST');
  assert.equal(sanitizeTaxLabel(''), 'VAT');
  assert.equal(sanitizeTaxLabel('x'.repeat(40)), 'x'.repeat(24));
  assert.equal(sanitizeGoogleResourceId(' 1AbC_-xyz '), '1AbC_-xyz');
  assert.equal(sanitizeGoogleResourceId('bad/id'), '');
  assert.equal(sanitizeGoogleResourceId(undefined), '');
  assert.equal(sanitizeInvoicePrefix('My Shop'), 'My-Shop');
});

test('normalizeCustomerEmail trims, rejects invalid and can throw in strict mode', () => {
  assert.equal(normalizeCustomerEmail(' a@b.co '), 'a@b.co');
  assert.equal(normalizeCustomerEmail('not-an-email'), '');
  assert.equal(normalizeCustomerEmail(''), '');
  assert.throws(
    () => normalizeCustomerEmail('not-an-email', true),
    /valid customer email/
  );
  assert.throws(
    () => normalizeCustomerEmail('a@b', true),
    /valid customer email/
  );
});

test('profile defaults are launch-safe and workspace stays off', () => {
  const defaults = defaultUserProfileFields('owner@example.test');
  assert.equal(defaults.onboardingCompleted, false);
  assert.equal(defaults.workspaceScreensEnabled, false);
  assert.equal(defaults.businessEmail, 'owner@example.test');
  assert.equal(defaults.invoicePrefix, 'INV-2026');
  assert.equal(defaults.brandAccent, 'emerald');
  assert.equal(defaults.invoiceTemplateStyle, 'classic');
  assert.equal(defaults.paymentTermsDays, 7);
  assert.equal(defaults.showCustomerAddressOnInvoice, true);
});

test('mapUserProfileDoc fills defaults when fields are missing', () => {
  const profile = mapUserProfileDoc('uid-1', {
    email: 'shop@example.test',
    createdAt: '2026-01-01T00:00:00.000Z',
  });
  assert.equal(profile.uid, 'uid-1');
  assert.equal(profile.displayName, 'Store Owner');
  assert.equal(profile.role, 'owner');
  assert.equal(profile.workspaceScreensEnabled, false);
  assert.equal(profile.businessType, 'Retail');
  assert.equal(profile.taxLabel, 'VAT');
  assert.equal(profile.createdAt, '2026-01-01T00:00:00.000Z');
  assert.match(profile.updatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
});

test('mapUserProfileDoc sanitizes malformed stored values', () => {
  const profile = mapUserProfileDoc('uid-2', {
    email: 'shop@example.test',
    businessType: 'Bank',
    invoicePrefix: '   ',
    defaultVatRate: 900,
    brandAccent: 'neon',
    taxLabel: '',
    paymentTermsDays: -9,
    invoiceTemplateStyle: 'fancy',
    linkedSpreadsheetId: 'has spaces',
    driveFolderId: 'folder_123',
    workspaceScreensEnabled: 'yes',
    showCustomerAddressOnInvoice: 'true',
  });
  assert.equal(profile.businessType, 'Retail');
  assert.equal(profile.invoicePrefix, 'INV-2026');
  assert.equal(profile.defaultVatRate, 100);
  assert.equal(profile.brandAccent, 'emerald');
  assert.equal(profile.taxLabel, 'VAT');
  assert.equal(profile.paymentTermsDays, 0);
  assert.equal(profile.invoiceTemplateStyle, 'classic');
  assert.equal(profile.linkedSpreadsheetId, '');
  assert.equal(profile.driveFolderId, 'folder_123');
  assert.equal(profile.workspaceScreensEnabled, false);
  assert.equal(profile.showCustomerAddressOnInvoice, true);
  assert.equal(profile.onboardingCompleted, false);
});
