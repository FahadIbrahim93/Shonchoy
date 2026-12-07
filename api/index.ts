import dotenv from 'dotenv';
import path from 'path';
import { pathToFileURL } from 'url';
import type { createApp as CreateAppFn } from '../server/app.ts';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();

const serverAppPath = path.resolve(process.cwd(), 'dist', 'server-app.mjs');
const { createApp } = (await import(pathToFileURL(serverAppPath).href)) as {
  createApp: typeof CreateAppFn;
};

// Vercel Express entry: export the app; do not call listen.
const app = await createApp({
  // On Vercel, static assets are served from public/** by the platform.
  // Keep SPA fallback off here so the function only owns /api/* rewrites.
  serveSpa: false,
});

export default app;
