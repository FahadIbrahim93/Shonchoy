import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs, query, where, updateDoc, terminate } from 'firebase/firestore';
import { restoreLedger } from '../server/restoreLedger.ts';
import { createAdminLedger } from './admin-ledger-harness.mjs';
import { isLedgerError } from '../server/ledger/errors.ts';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';
test('shop isolation, ledger recovery and concurrent payment retries', async () => {
  const suffix = crypto.randomUUID();
  const clients = ['a','b'].map(prefix => {
    const uid = prefix + suffix;
    const app = initializeApp({projectId, apiKey:'demo', appId:'demo'}, uid);
    const db = getFirestore(app);
    connectFirestoreEmulator(db, '127.0.0.1', Number(host.split(':')[1]), {mockUserToken:{sub:uid,email_verified:true}});
    return { uid, app, db };
  });
  const [a,b] = clients;
  const admin = createAdminLedger('owner-ledger');
  try {
    // Client store is kept for ensureUserProfile (onboarding profile shape).
    globalThis.ownerFixture = {db:a.db, auth:{}, OperationType:{}, handleFirestoreError(e){throw e;}};
    registerHooks({resolve(spec, ctx, next) {
      if (spec === './firebase' && ctx.parentURL?.endsWith('firestoreStore.ts')) return {
        url: 'data:text/javascript,export const {db,auth,OperationType,handleFirestoreError}=globalThis.ownerFixture', shortCircuit:true };
      return next(spec, ctx);
    }});
    const store = await import('../services/firestoreStore.ts');
    await store.ensureUserProfile({uid:a.uid,email:'fixture@example.invalid'});
    assert.equal((await getDoc(doc(a.db,'users',a.uid))).data().onboardingCompleted,false);
    const own = (client, name) => getDocs(query(collection(client.db,name),where('ownerId','==',client.uid)));
    for (const group of ['items','customers','invoices','payments']) assert.equal((await own(a,group)).size,0);
    const date = new Date().toISOString();
    const itemId='i'+suffix, customerId='c'+suffix, invoiceId='v'+suffix;
    const raw = { businessProfile:{uid:a.uid},exportedAt:date,
      items:[{id:itemId,name:'Rice',sku:'R',category:'Grocery',quantity:1,price:250,lowStockThreshold:1,updatedAt:date}],
      customers:[{id:customerId,name:'Fixture',phone:'',currentAddress:'',addressHistory:[],createdAt:date,updatedAt:date}],
      invoices:[{id:invoiceId,invoiceNumber:'INV-1',customerId,customerName:'Fixture',
        items:[{itemId,name:'Rice',sku:'R',quantity:4,price:250}],subtotal:1000,vatRate:0,vat:0,total:1000,amountPaid:400,paid:false,createdAt:date}],
      payments:[{id:'p'+suffix,invoiceId,invoiceNumber:'INV-1',customerName:'Fixture',method:'cash',transactionId:'FIRST',amount:400,status:'completed',createdAt:date}] };
    const db = admin.db;
    const unclassified = structuredClone(raw);
    unclassified.payments[0].needsReview = true;
    await assert.rejects(restoreLedger(db,a.uid,unclassified), /payments that need review\. No records were restored/);
    assert.equal((await own(a,'payments')).size,0);
    assert.equal((await own(a,'invoices')).size,0);
    await assert.rejects(restoreLedger(db,b.uid,raw), /belonging to this shop/);
    const verified = structuredClone(raw);
    verified.payments[0].needsReview = false;
    assert.deepEqual(await restoreLedger(db,a.uid,verified),{restored:true});
    assert.equal((await getDoc(doc(a.db,'payments',raw.payments[0].id))).data().needsReview, undefined);
    assert.deepEqual(await restoreLedger(db,a.uid,raw),{restored:false});
    const changed = structuredClone(raw);
    changed.items[0].quantity++;
    await assert.rejects(restoreLedger(db,a.uid,changed), /empty shop/);
    for (const group of ['items','customers','invoices','payments']) {
      const docs=await own(a,group);
      assert.equal(docs.size,1);
      assert.equal((await own(b,group)).size,0);
      const ref=doc(b.db,group,docs.docs[0].id);
      const denied=e=>e.code==='permission-denied';
      await assert.rejects(getDoc(ref),denied);
      await assert.rejects(updateDoc(ref,{ownerId:b.uid}),denied);
    }
    const inv=(await getDoc(doc(a.db,'invoices',invoiceId))).data();
    assert.equal(inv.total-inv.amountPaid,600);
    assert.equal(inv.createdAt.toDate().toISOString(),date);
    assert.equal((await own(a,'items')).docs[0].data().quantity,1);
    assert.equal((await own(a,'payments')).docs[0].data().amount,400);
    const pay=(transactionId,amount)=>admin.store.recordPayment(a.uid,{invoiceId,method:'cash',transactionId,amount});
    await pay('FIRST',400);
    await pay('SECOND',600);
    assert.equal((await own(a,'payments')).size,2);
    assert.equal((await getDoc(doc(a.db,'invoices',invoiceId))).data().paid,true);

    const created = await admin.store.createItem(a.uid, {
      requestId: crypto.randomUUID(),
      name: 'Retry fixture',
      sku: 'RETRY',
      category: 'Test',
      quantity: 1,
      price: 1000,
      lowStockThreshold: 1,
    });
    const pristine = await admin.store.createSale(a.uid, {
      requestId: crypto.randomUUID(),
      customerName: 'Payment retry fixture',
      items: [{ itemId: created.itemId, quantity: 1 }],
      paid: false,
    });
    assert.equal(pristine.total,1000);
    const retry = (transactionId,amount) => admin.store.recordPayment(
      a.uid,{invoiceId:pristine.invoiceId,method:'cash',transactionId,amount});
    const receipts = async () => (await own(a,'payments')).docs
      .map(row => row.data()).filter(row => row.invoiceId === pristine.invoiceId).map(row => row.amount).sort((x,y) => x-y);
    const readInvoice = async () => (await getDoc(doc(a.db,'invoices',pristine.invoiceId))).data();
    await Promise.all([retry('RACE',400),retry('RACE',400)]);
    assert.deepEqual(await receipts(),[400]);
    const partial = await readInvoice();
    assert.equal(partial.paid,false);
    assert.equal(partial.total-partial.amountPaid,600);
    await assert.rejects(
      () => retry('RACE',450),
      (err) => isLedgerError(err) && err.code === 'shonchoy/payment-conflict' && /different payment/.test(err.message),
    );
    await Promise.all([retry('SETTLE',600),retry('SETTLE',600)]);
    const settled = await readInvoice();
    assert.equal(settled.paid,true);
    assert.equal(settled.amountPaid,1000);
    assert.deepEqual(await receipts(),[400,600]);
  } finally {
    for (const client of clients) { await terminate(client.db); await deleteApp(client.app); }
    await admin.dispose();
  }
});
