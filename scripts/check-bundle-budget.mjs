import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const BUDGET_BYTES = 550_000;

const assetsDir = resolve(import.meta.dirname, '..', 'dist', 'assets');
let files;
try {
  files = readdirSync(assetsDir).filter((name) => name.endsWith('.js'));
} catch (error) {
  console.error(`✖ bundle budget: cannot read ${assetsDir} (${error.message}). Run the Vite build first.`);
  process.exit(1);
}

const rows = files
  .map((name) => ({ name, bytes: readFileSync(join(assetsDir, name)).length }))
  .sort((a, b) => b.bytes - a.bytes);

if (rows.length === 0) {
  console.error(`✖ bundle budget: no JS chunks found in ${assetsDir}.`);
  process.exit(1);
}

for (const { name, bytes } of rows) {
  console.log(`  ${(bytes / 1000).toFixed(2)} kB  ${name}`);
}

const over = rows.filter((row) => row.bytes > BUDGET_BYTES);
if (over.length > 0) {
  for (const { name, bytes } of over) {
    console.error(`✖ bundle budget: ${name} is ${(bytes / 1000).toFixed(2)} kB, over the 550 kB limit.`);
  }
  process.exit(1);
}

console.log(
  `✔ bundle budget: ${rows.length} JS chunks, largest ${(rows[0].bytes / 1000).toFixed(2)} kB ≤ 550 kB`
);
