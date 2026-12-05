import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const require = createRequire(process.env.BROWSER_TOOLS + '/package.json');
const { chromium } = require('playwright');
const origin = 'http://127.0.0.1:4319';
const authOrigin = 'http://127.0.0.1:9099';
const projectId = 'demo-shonchoy';
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8713');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
assert.equal(process.env.SHONCHOY_ALLOW_HOSTED_FIREBASE, undefined);

const email = 'synthetic-browser@shonchoy.test';
const password = 'local-synthetic-only-91';
async function post(url, body, headers = {}) {
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.ok(response.ok, await response.clone().text());
  return response.json();
}
const { localId: uid } = await post(authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-shonchoy-api-key', { email, password, returnSecureToken: true });
await post(authOrigin + '/identitytoolkit.googleapis.com/v1/projects/demo-shonchoy/accounts:update', { localId: uid, emailVerified: true }, { authorization: 'Bearer owner' });

const admin = initializeApp({ projectId });
const db = getFirestore(admin);
const at = Timestamp.now();
const yesterday = Timestamp.fromMillis(at.toMillis() - 86400000);
const invoices = [
  { id: 'today', total: 1000, amountPaid: 400, paid: false, createdAt: at },
  { id: 'legacy', total: 500, paid: true, createdAt: yesterday },
];
const batch = db.batch();
// Emulate a normally onboarded owner. The immutable uid/role and required
// defaults must be present so startup can attach the real ledger listeners.
batch.set(db.doc('users/' + uid), {
  uid, email, displayName: 'Synthetic Owner', role: 'owner',
  onboardingCompleted: true, businessName: 'Synthetic Test Shop', businessType: 'Retail',
  businessPhone: '', businessEmail: email, businessAddress: '', binOrTin: '',
  invoicePrefix: 'INV-2026', defaultVatRate: 5, bkashNumber: '', nagadNumber: '',
  invoiceFooterNote: 'Thank you for your business!', brandAccent: 'emerald', taxLabel: 'VAT',
  paymentTermsDays: 7, invoiceTemplateStyle: 'classic', showCustomerAddressOnInvoice: true,
  linkedSpreadsheetId: '', driveFolderId: '', createdAt: at, updatedAt: at,
});
for (const { id, ...data } of invoices) {
  batch.set(db.doc('invoices/' + id), { ...data, ownerId: uid, invoiceNumber: 'INV-TEST-' + id, customerName: 'Synthetic Buyer', customerId: 'test-buyer', items: [], subtotal: data.total, vat: 0, vatRate: 0, paymentMethod: '', updatedAt: at });
}
for (const [id, amount, method, status] of [
  ['RECEIPT-A', 400, 'cash', 'completed'], ['RECEIPT-B', 200, 'nagad', 'pending'],
  ['RECEIPT-C', 250, 'bkash', 'failed'], ['RECEIPT-D', 330, 'other', 'completed'],
  ['RECEIPT-E', 440, 'cash', 'unknown'],
]) {
  batch.set(db.doc('payments/' + id), { ownerId: uid, customerName: 'Synthetic Buyer', invoiceId: 'today', invoiceNumber: 'INV-TEST-today', transactionId: id, method, status, amount, createdAt: at });
}
await batch.commit();

let browser;
try {
  const transformed = await (await fetch(origin + '/services/firebase.ts')).text();
  // Use the same Vite-optimized Auth SDK instance as the shipped app module.
  const authModule = transformed.match(/["']([^"']*firebase_auth\.js[^"']*)["']/)?.[1];
  assert.ok(authModule, 'Vite did not emit the Auth SDK module URL.');
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  await context.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  const messages = [];
  page.on('console', message => messages.push(message.type() + ': ' + message.text()));
  page.on('requestfailed', request => {
    if (new URL(request.url()).hostname === '127.0.0.1') messages.push('loopback request failed: ' + new URL(request.url()).pathname + ' ' + request.failure()?.errorText);
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('shonchoy_locale', 'en'));
  await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  // Authenticate a synthetic account into the actual app against the emulator;
  // this does not test hosted Google OAuth, nor does it replace app components.
  await page.evaluate(async ({ authModule, email, password }) => {
    const [{ auth }, { signInWithEmailAndPassword }] = await Promise.all([import('/services/firebase.ts'), import(authModule)]);
    await signInWithEmailAndPassword(auth, email, password);
  }, { authModule, email, password });

  const amountText = (actual, amount) => assert.match(actual, new RegExp('৳\\s*' + amount + '(?!\\d)'));
  const overview = page.getByText('Collected Revenue', { exact: true });
  await overview.waitFor();
  try {
    await page.waitForFunction(() => [...document.querySelectorAll('span')].some(e => e.textContent === 'Collected Revenue' && /৳900(?!\d)/.test(e.parentElement.parentElement.innerText)));
  } catch (error) {
    console.log('Rendered Overview after auth:', await overview.evaluate(e => e.parentElement.parentElement.innerText));
    console.log('Browser diagnostics:', JSON.stringify({ messages: messages.slice(-40), errors }));
    await page.screenshot({ path: process.env.BROWSER_EVIDENCE + '/payments-overview-failure.png', fullPage: true });
    const firestoreModule = transformed.match(/["']([^"']*firebase_firestore\.js[^"']*)["']/)?.[1];
    if (firestoreModule) {
      try {
        const counts = await Promise.race([page.evaluate(async (modulePath) => {
          const [{ auth, db }, { collection, getDocsFromServer, query, where }] = await Promise.all([import('/services/firebase.ts'), import(modulePath)]);
          const check = async group => {
            try { return (await getDocsFromServer(query(collection(db, group), where('ownerId', '==', auth.currentUser.uid)))).size; }
            catch (e) { return [e.code, e.message]; }
          };
          return { emailVerified: auth.currentUser?.emailVerified, invoices: await check('invoices'), payments: await check('payments') };
        }, firestoreModule), new Promise(resolve => setTimeout(() => resolve({ boundedProbe: 'timed out' }), 12000))]);
        console.log('Authenticated server read:', JSON.stringify(counts));
      } catch (probeError) { console.log('Authenticated server read failed:', probeError.message); }
    }
    throw error;
  }
  const overviewText = await overview.evaluate(e => e.parentElement.parentElement.innerText);
  amountText(overviewText, 900);

  await page.getByRole('button', { name: 'Payments', exact: true }).first().click();
  for (const [id, amount] of [['day-end-sales', '1,?000'], ['day-end-collected', 400], ['day-end-remaining', 600]]) {
    amountText(await page.getByTestId(id).innerText(), amount);
  }
  for (const [label, amount] of [['Cash Register', 400], ['Nagad Collections', 0], ['bKash Collections', 0]]) {
    const card = await page.getByText(label, { exact: true }).evaluate(e => e.parentElement.parentElement.innerText);
    amountText(card, amount);
  }
  for (const [id, status] of [['RECEIPT-A','Completed'], ['RECEIPT-B','Pending'], ['RECEIPT-C','Failed'], ['RECEIPT-D','Needs review'], ['RECEIPT-E','Needs review']]) {
    assert.match(await page.getByRole('row').filter({ hasText: id }).innerText(), new RegExp(status));
  }
  await page.screenshot({ path: process.env.BROWSER_EVIDENCE + '/payments-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  amountText(await page.getByTestId('day-end-collected').innerText(), 400);
  await page.screenshot({ path: process.env.BROWSER_EVIDENCE + '/payments-mobile.png', fullPage: true });
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.getByRole('button', { name: 'Business & Account', exact: true }).first().click();
  await page.getByText('Some payments need review. You can download this JSON for review, but it cannot be used to restore the full ledger.', { exact: true }).waitFor();
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Store Backup (JSON)', exact: true }).click();
  const download = await downloadEvent;
  const chunks = [];
  const stream = await download.createReadStream();
  assert.ok(stream, 'backup JSON must have a readable download');
  for await (const chunk of stream) chunks.push(chunk);
  const downloaded = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  assert.equal(downloaded.payments.length, 5);
  assert.deepEqual(downloaded.payments.filter(({ needsReview }) => needsReview)
    .map(({ transactionId }) => transactionId).sort(), ['RECEIPT-D', 'RECEIPT-E']);
  console.log('Backup warning shown; all five payment records and both review markers were preserved.');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({
    entry: origin + '/', synthetic: true, overviewRevenue: 900,
    dayEnd: { sales: 1000, collected: 400, remaining: 600 },
    methodTotals: { cash: 400, bkash: 0, nagad: 0 },
    statuses: ['Completed','Pending','Failed','Needs review','Needs review'], mobile: true,
  }));
} finally {
  await browser?.close();
  await deleteApp(admin);
}
