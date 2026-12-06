// Local and `npm start` entry: builds the app with createApp() (which runs the
// #25 staging guard before any Admin call) and listens. Vercel uses
// api/index.ts instead, which exports the same app without listening.
import { createApp } from './server/app.ts';

async function startServer() {
  const production = process.env.NODE_ENV === 'production';
  const app = await createApp({ serveDist: production });
  if (!production) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Shonchoy server running on http://0.0.0.0:${port}`);
  });
}

startServer();
