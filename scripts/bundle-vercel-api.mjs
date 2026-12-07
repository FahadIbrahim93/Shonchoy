/**
 * Bundle the Vercel Express entry so server/*.ts and friends are inlined.
 *
 * Vercel compiles api/*.ts in isolation and leaves bare `../server/app.ts`
 * imports unresolved (FUNCTION_INVOCATION_FAILED / ERR_MODULE_NOT_FOUND).
 * Emitting a single ESM api/index.js with packages external lets NFT trace
 * npm deps while local TypeScript sources ship inside the function.
 *
 * The outfile is committed: vercel.json functions patterns are matched against
 * the repo before build, so a gitignored api/index.js causes unused_function.
 */
import * as esbuild from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, rmSync } from 'node:fs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outfile = join(root, 'api', 'index.js');

// Prefer the bundled JS entry; remove a stale TypeScript sibling if present.
if (existsSync(join(root, 'api', 'index.ts'))) {
  rmSync(join(root, 'api', 'index.ts'));
}

await esbuild.build({
  absWorkingDir: root,
  entryPoints: [join(root, 'api', 'entry.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  logLevel: 'info',
  // Keep JSON import attributes used by firebaseTarget / productionFirebase.
  loader: { '.json': 'json' },
});

console.log(`Bundled Vercel API entry → ${outfile}`);
