import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import hostedConfig from './firebase-applet-config.json' with { type: 'json' };
import {
  firebaseClientDefines,
  PRODUCTION_MARKER_FILE,
  STAGING_MARKER_FILE,
} from './services/firebaseTarget.ts';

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
  // Release id shown in error reports, so a crash can be tied to the deploy that caused it.
  const release = (pick('SHONCHOY_RELEASE') || pick('VERCEL_GIT_COMMIT_SHA').slice(0, 12) || 'dev')
    .replace(/[^A-Za-z0-9._-]/g, '')
    .slice(0, 40);
  return {
    define: { ...define, __SHONCHOY_RELEASE__: JSON.stringify(release) },
    build: {
      // Explicit budget: vendor splits keep every chunk under this except the
      // Firestore SDK (509 kB raw / ~129 kB gzip), which ships as one module
      // and cannot be split further without deferring Firestore altogether.
      chunkSizeWarningLimit: 550,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            // Firebase is the largest dependency; separating Firestore from Auth
            // keeps every vendor chunk under the 500 kB warning and lets a
            // Firestore-only change reuse the cached Auth chunk.
            if (id.includes('/@firebase/firestore') || id.includes('/firebase/firestore')) {
              return 'firebase-firestore';
            }
            if (id.includes('/@firebase/auth') || id.includes('/firebase/auth')) {
              return 'firebase-auth';
            }
            if (id.includes('firebase') || id.includes('@firebase')) return 'firebase';
            if (id.includes('recharts') || id.includes('/d3-')) return 'charts';
            if (id.includes('/react-dom/') || id.includes('/react/') || id.includes('/scheduler/')) {
              return 'react';
            }
          },
        },
      },
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      hmr: false,
    },
    plugins: [react(), tailwindcss(), {
      name: 'shonchoy-firebase-target-markers',
      apply: 'build',
      generateBundle() {
        if (stageProjectId) {
          this.emitFile({
            type: 'asset', fileName: STAGING_MARKER_FILE,
            source: JSON.stringify({
              projectId: stageProjectId,
              databaseId: JSON.parse(define.__SHONCHOY_STAGE_DATABASE_ID__),
            }),
          });
          return;
        }
        if (mode === 'production') {
          this.emitFile({
            type: 'asset', fileName: PRODUCTION_MARKER_FILE,
            source: JSON.stringify({
              projectId: hostedConfig.projectId,
              databaseId: hostedConfig.firestoreDatabaseId,
            }),
          });
        }
      },
    }],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
  };
});
