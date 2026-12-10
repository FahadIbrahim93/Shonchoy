import dotenv from 'dotenv';
import path from 'path';
import { createApp } from '../server/app.ts';
import { installProcessHandlers } from '../server/observability.ts';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();
installProcessHandlers();

// Vercel Express entry: export the app; do not call listen.
// Bundled to api/index.js by scripts/bundle-vercel-api.mjs during `npm run build`.
const app = await createApp({
  // On Vercel, static assets are served from public/** by the platform.
  // Keep SPA fallback off here so the function only owns /api/* rewrites.
  serveSpa: false,
});

export default app;
