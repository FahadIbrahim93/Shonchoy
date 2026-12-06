// Vercel-only build step, configured as `buildCommand` in vercel.json. It is
// never part of `npm run build`. It refuses to run outside Vercel, refuses any
// Vercel environment other than a staging preview (production has no approved
// credential path yet; that is B5), builds the browser bundle with the #25
// staging target, checks the staging marker, then copies dist/ into public/
// because Vercel serves static assets only from public/** (express.static is
// ignored there). The function itself reads dist/shonchoy-staging-target.json
// through functions["api/index.ts"].includeFiles.
import { cpSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const env = process.env;
function refuse(message) {
  console.error(`vercel-build: ${message}`);
  process.exit(1);
}
if (env.VERCEL !== '1') refuse('this step only runs on Vercel. Use `npm run build` locally.');
if (env.VERCEL_ENV !== 'preview') {
  refuse(`refusing VERCEL_ENV=${env.VERCEL_ENV || '(unset)'}: only a staging preview may build. Production is planned separately (B5).`);
}
if (env.SHONCHOY_FIREBASE_TARGET !== 'staging') refuse('SHONCHOY_FIREBASE_TARGET=staging is required.');

const vite = path.resolve('node_modules', '.bin', process.platform === 'win32' ? 'vite.cmd' : 'vite');
const built = spawnSync(vite, ['build'], { stdio: 'inherit', env: { ...env, NODE_ENV: 'production' } });
if (built.status !== 0) refuse('vite build failed.');
if (!existsSync(path.resolve('dist', 'shonchoy-staging-target.json'))) {
  refuse('the staging build marker is missing; the runtime guard would refuse to start.');
}
cpSync(path.resolve('dist'), path.resolve('public'), { recursive: true });
console.log('vercel-build: staging bundle built and copied to public/.');
