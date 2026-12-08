import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlanGuard, readPlanRecord } from '../server/plan.ts';

function fakeDatabase(data) {
  return {
    doc: () => ({
      get: async () => ({ exists: Boolean(data), data: () => data }),
    }),
  };
}

function fakeResponse() {
  return {
    statusCode: 200,
    body: undefined,
    headers: {},
    setHeader(key, value) {
      this.headers[key] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

function run(guard, uid = 'owner-a') {
  const res = fakeResponse();
  let nextCalls = 0;
  return Promise.resolve(guard({ user: { uid } }, res, () => {
    nextCalls += 1;
  })).then(() => ({ res, nextCalls }));
}

const day = 86_400_000;

test('the guard lets a paid or trial shop through', async () => {
  const paid = await run(
    createPlanGuard({
      database: fakeDatabase({ paidThrough: new Date(Date.now() + 10 * day) }),
    })
  );
  assert.equal(paid.nextCalls, 1);
  assert.equal(paid.res.statusCode, 200);

  const trial = await run(
    createPlanGuard({
      database: fakeDatabase({ trialEndsAt: new Date(Date.now() + 3 * day) }),
    })
  );
  assert.equal(trial.nextCalls, 1);
});

test('the guard blocks an expired plan with a stable error code', async () => {
  const { res, nextCalls } = await run(
    createPlanGuard({
      database: fakeDatabase({ trialEndsAt: new Date(Date.now() - day) }),
    })
  );
  assert.equal(nextCalls, 0);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'shonchoy/plan-read-only');
  assert.equal(res.body.details.planState, 'readOnly');
  assert.equal(res.headers['Cache-Control'], 'private, no-store');
});

test('the guard blocks an explicit hard lock immediately', async () => {
  const { res, nextCalls } = await run(
    createPlanGuard({ database: fakeDatabase({ state: 'readOnly' }) })
  );
  assert.equal(nextCalls, 0);
  assert.equal(res.statusCode, 403);
});

test('the guard fails open when the plan store is unavailable', async () => {
  const failures = [];
  const { nextCalls } = await run(
    createPlanGuard({
      database: {
        doc: () => ({
          get: async () => {
            throw new Error('firestore unavailable');
          },
        }),
      },
      onLookupError: (error, meta) => failures.push([error.message, meta.uid]),
    })
  );
  assert.equal(nextCalls, 1);
  assert.deepEqual(failures, [['firestore unavailable', 'owner-a']]);
});

test('a request without a verified uid is not blocked by the plan guard', async () => {
  const { nextCalls } = await run(
    createPlanGuard({ database: fakeDatabase({ state: 'readOnly' }) }),
    ''
  );
  assert.equal(nextCalls, 1);
});

test('Firestore timestamps and unknown states are normalised', () => {
  const when = new Date('2027-01-01T00:00:00.000Z');
  const record = readPlanRecord({
    state: 'trial',
    trialEndsAt: { toDate: () => when },
    paidThrough: null,
    graceEndsAt: '2026-12-31T00:00:00.000Z',
    note: 'synthetic',
  });
  assert.equal(record.state, 'trial');
  assert.equal(record.trialEndsAt, '2027-01-01T00:00:00.000Z');
  assert.equal(record.paidThrough, null);
  assert.equal(record.graceEndsAt, '2026-12-31T00:00:00.000Z');
  assert.equal(record.note, 'synthetic');
  assert.equal(readPlanRecord({ state: 'root' }).state, undefined);
});
