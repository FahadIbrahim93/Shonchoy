import test from 'node:test';
import assert from 'node:assert/strict';
import { GRACE_DAYS, TRIAL_DAYS, resolvePlanAccess } from '../domain/plan.ts';

const now = new Date('2026-12-08T00:00:00.000Z');
const inDays = (days) => new Date(now.getTime() + days * 86_400_000).toISOString();

test('A6 defaults stay at a 7-day trial and 7-day grace', () => {
  assert.equal(TRIAL_DAYS, 7);
  assert.equal(GRACE_DAYS, 7);
});

test('a shop without a plan document is grandfathered and writable', () => {
  assert.deepEqual(resolvePlanAccess(null, now), {
    state: 'unset',
    writeAllowed: true,
    until: null,
    daysLeft: null,
  });
});

test('a running trial counts down in whole days and allows writes', () => {
  assert.deepEqual(resolvePlanAccess({ trialEndsAt: inDays(3) }, now), {
    state: 'trial',
    writeAllowed: true,
    until: inDays(3),
    daysLeft: 3,
  });
});

test('a paid plan allows writes until its paid-through date', () => {
  const access = resolvePlanAccess({ paidThrough: inDays(20) }, now);
  assert.equal(access.state, 'active');
  assert.equal(access.writeAllowed, true);
  assert.equal(access.daysLeft, 20);
});

test('an expired payment grants the derived 7-day grace window', () => {
  const access = resolvePlanAccess({ paidThrough: inDays(-2) }, now);
  assert.equal(access.state, 'grace');
  assert.equal(access.writeAllowed, true);
  assert.equal(access.daysLeft, GRACE_DAYS - 2);
});

test('an explicit grace end extends the derived window and is respected', () => {
  const access = resolvePlanAccess(
    { paidThrough: inDays(-2), graceEndsAt: inDays(5) },
    now
  );
  assert.equal(access.state, 'grace');
  assert.equal(access.daysLeft, 5);
});

test('an expired trial becomes view-only', () => {
  assert.deepEqual(resolvePlanAccess({ trialEndsAt: inDays(-1) }, now), {
    state: 'readOnly',
    writeAllowed: false,
    until: null,
    daysLeft: null,
  });
});

test('an expired paid plan and grace become view-only', () => {
  const access = resolvePlanAccess(
    { paidThrough: inDays(-30), graceEndsAt: inDays(-20) },
    now
  );
  assert.equal(access.state, 'readOnly');
  assert.equal(access.writeAllowed, false);
});

test('an explicit hard lock wins over a future paid-through date', () => {
  const access = resolvePlanAccess(
    { state: 'readOnly', paidThrough: inDays(10) },
    now
  );
  assert.equal(access.state, 'readOnly');
  assert.equal(access.writeAllowed, false);
});

test('open-ended admin grants do not invent an expiry', () => {
  assert.equal(resolvePlanAccess({ state: 'active' }, now).state, 'active');
  assert.equal(resolvePlanAccess({ state: 'active' }, now).writeAllowed, true);
  assert.equal(resolvePlanAccess({ state: 'trial' }, now).daysLeft, null);
  assert.equal(resolvePlanAccess({ state: 'trial' }, now).writeAllowed, true);
});

test('unknown state values are ignored instead of granting access', () => {
  const access = resolvePlanAccess({ state: 'superuser' }, now);
  assert.equal(access.state, 'unset');
  assert.equal(access.writeAllowed, true);
});
