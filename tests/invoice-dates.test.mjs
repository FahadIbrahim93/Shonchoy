// The Invoices CSV must date each sale on the same calendar day that the
// Invoices date filter puts it in. Shonchoy shops run on Asia/Dhaka (UTC+6).
process.env.TZ = 'Asia/Dhaka';
import test from 'node:test';
import assert from 'node:assert/strict';
const { invoiceCsvDate, toLocalDateString } = await import('../services/invoiceDates.ts');

const cases = [
  ['00:00 Dhaka, UTC is still the day before', '2026-12-04T18:00:00.000Z', '2026-12-05'],
  ['02:20 Dhaka, the pilot gate 2 sale', '2026-12-04T20:20:00.000Z', '2026-12-05'],
  ['05:59 Dhaka, last minute before UTC catches up', '2026-12-04T23:59:59.999Z', '2026-12-05'],
  ['06:00 Dhaka, UTC midnight', '2026-12-05T00:00:00.000Z', '2026-12-05'],
  ['23:59 Dhaka, end of the same day', '2026-12-05T17:59:59.999Z', '2026-12-05'],
  ['00:00 Dhaka the next day', '2026-12-05T18:00:00.000Z', '2026-12-06'],
];

for (const [label, createdAt, day] of cases) {
  test(`CSV date matches the local day: ${label}`, () => {
    assert.equal(invoiceCsvDate(createdAt), day);
    assert.equal(invoiceCsvDate(createdAt), toLocalDateString(new Date(createdAt)),
      'the CSV day must equal the day the Invoices filter uses');
  });
}
