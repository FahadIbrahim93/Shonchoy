import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const testDir = join(root, 'tests');
const files = readdirSync(testDir)
  .filter((name) => name.endsWith('.test.mjs'))
  .sort()
  .map((name) => join(testDir, name));

if (!files.length) {
  console.error('No test files matched tests/*.test.mjs');
  process.exit(1);
}

// The unit suite exercises the client-side ledger fallback, which is gated off
// in production builds. Set the flag here so the suite behaves identically on
// every OS instead of relying on a POSIX-only "VAR=1 node" prefix.
//
// --coverage adds a regression floor measured on 2026-12-08 (54-55/81/61
// lines/branches/functions after the storeProfile split; the line figure moves
// with date-dependent branches). Raise the floors when suites grow; never lower
// them to make a change pass. Emulator suites cover the server paths this
// process never loads.
const coverage = process.argv.includes('--coverage');
const coverageFlags = [
  '--experimental-test-coverage',
  '--test-coverage-lines=52',
  '--test-coverage-branches=79',
  '--test-coverage-functions=58',
];
const result = spawnSync(process.execPath, [...(coverage ? coverageFlags : []), '--test', ...files], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, SHONCHOY_CLIENT_LEDGER: '1' },
});

process.exit(result.status ?? 1);
