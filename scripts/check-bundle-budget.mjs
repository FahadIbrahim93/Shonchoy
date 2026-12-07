// Initial-route budget. The signed-out landing route must stay under 200 kB
// gzip, and the Firestore SDK must not be part of it. Runs after `npm run build`
// in the verification gate, so a regression fails CI instead of being noticed
// after a release.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const BUDGET_BYTES = 200 * 1024;
const dist = path.resolve(process.cwd(), 'dist');
const html = readFileSync(path.join(dist, 'index.html'), 'utf8');

// Everything the first HTML document fetches before the app can paint: the
// entry module, Vite's modulepreload links, and the stylesheet.
const refs = new Set();
for (const match of html.matchAll(/<script[^>]+src="([^"]+)"/g)) refs.add(match[1]);
for (const match of html.matchAll(/<link[^>]+href="([^"]+\.(?:js|css))"/g)) refs.add(match[1]);

const rows = [];
let total = 0;
for (const ref of refs) {
  const file = path.join(dist, ref.replace(/^\//, ''));
  const raw = readFileSync(file);
  const gzip = gzipSync(raw, { level: 9 }).length;
  total += gzip;
  rows.push({ asset: path.basename(file), raw, gzip });
}
rows.sort((a, b) => b.gzip - a.gzip);

console.log('Initial route (index.html references):');
for (const row of rows) {
  console.log(`  ${row.asset.padEnd(42)} ${(row.gzip / 1024).toFixed(2).padStart(8)} kB gzip`);
}
console.log(`  ${'TOTAL'.padEnd(42)} ${(total / 1024).toFixed(2).padStart(8)} kB gzip`);

const deferred = [];
for (const match of html.matchAll(/<link[^>]+href="([^"]+)"/g)) {
  if (match[1].includes('firestore')) deferred.push(match[1]);
}
const firestoreRefs = [...refs].filter((ref) => /firestore/i.test(ref));
if (firestoreRefs.length || deferred.length) {
  throw new Error(
    `The Firestore SDK must not load on the signed-out route. Found: ${[...firestoreRefs, ...deferred].join(', ')}`
  );
}

if (total > BUDGET_BYTES) {
  throw new Error(
    `Initial route is ${(total / 1024).toFixed(2)} kB gzip, over the ${BUDGET_BYTES / 1024} kB budget.`
  );
}
console.log(`Budget OK: ${(total / 1024).toFixed(2)} kB gzip ≤ ${BUDGET_BYTES / 1024} kB.`);
