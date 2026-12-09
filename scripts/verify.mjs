import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

const steps = [
  ['Type-check (tsc --noEmit)', process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit']],
  ['Lint (ESLint: TypeScript + Firestore rules)', process.execPath, ['node_modules/eslint/bin/eslint.js', '.']],
  ['Unit tests + coverage floors', process.execPath, ['scripts/run-tests.mjs', '--coverage']],
  ['Vite build', process.execPath, ['node_modules/vite/bin/vite.js', 'build']],
  ['Bundle budget (550 kB per JS chunk)', process.execPath, ['scripts/check-bundle-budget.mjs']],
  ['Bundle Vercel API', process.execPath, ['scripts/bundle-vercel-api.mjs']],
  ['Build drift check (api/index.js)', 'git', ['diff', '--exit-code', '--', 'api/index.js']],
  ['Production smoke', process.execPath, ['scripts/smoke-production.mjs']],
];

for (const [label, command, args] of steps) {
  console.log(`\n▶ ${label}`);
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (result.error) {
    console.error(`✖ ${label}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`✖ ${label} failed with exit code ${result.status}`);
    process.exit(result.status ?? 1);
  }
}

console.log('\n✔ verify: all steps passed');
