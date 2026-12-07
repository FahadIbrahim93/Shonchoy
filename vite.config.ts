import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { firebaseClientDefines, STAGING_MARKER_FILE } from './services/firebaseTarget.ts';

export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), '');
  const pick = (key: string) =>
    process.env[key] || fileEnv[key] || '';
  const define = firebaseClientDefines(mode, {
      VERCEL_ENV: pick('VERCEL_ENV'),
      SHONCHOY_FIREBASE_TARGET: pick('SHONCHOY_FIREBASE_TARGET'),
      SHONCHOY_STAGING_PROJECT_ID: pick('SHONCHOY_STAGING_PROJECT_ID'),
      SHONCHOY_STAGING_DATABASE_ID: pick('SHONCHOY_STAGING_DATABASE_ID'),
      SHONCHOY_STAGING_CLIENT_CONFIG: pick('SHONCHOY_STAGING_CLIENT_CONFIG'),
      SHONCHOY_ALLOW_HOSTED_FIREBASE: pick('SHONCHOY_ALLOW_HOSTED_FIREBASE'),
      FIRESTORE_EMULATOR_HOST: pick('FIRESTORE_EMULATOR_HOST'),
      FIREBASE_AUTH_EMULATOR_HOST: pick('FIREBASE_AUTH_EMULATOR_HOST'),
  });
  const stageProjectId = JSON.parse(define.__SHONCHOY_STAGE_PROJECT_ID__);
  return {
    define,
    server: {
      port: 3000,
      host: '0.0.0.0',
      hmr: false,
    },
    plugins: [react(), tailwindcss(), {
      name: 'shonchoy-staging-target',
      apply: 'build',
      generateBundle() {
        if (stageProjectId) this.emitFile({
          type: 'asset', fileName: STAGING_MARKER_FILE,
          source: JSON.stringify({ projectId: stageProjectId, databaseId: JSON.parse(define.__SHONCHOY_STAGE_DATABASE_ID__) }),
        });
      },
    }],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          // Large, slow-changing dependencies get their own long-cache chunks so
          // an app release does not re-download them. Screens are already split
          // by `React.lazy` in App.tsx.
          manualChunks: {
            // Auth is on the signed-out route; Firestore is loaded only by the
            // store gateway after sign-in, so it gets its own async chunk.
            'vendor-firebase': ['firebase/app', 'firebase/auth'],
            'vendor-firestore': ['firebase/firestore'],
            'vendor-icons': ['lucide-react'],
          },
        },
      },
    },
  };
});
