import path from 'path';
import * as esbuild from 'esbuild';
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
  let outDir = path.resolve(__dirname, 'dist');
  return {
    define,
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            if (id.includes('firebase') || id.includes('@firebase')) return 'firebase';
            if (id.includes('recharts')) return 'charts';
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
      configResolved(config) {
        outDir = path.resolve(config.root, config.build.outDir);
      },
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
      async closeBundle() {
        await esbuild.build({
          entryPoints: [path.resolve(__dirname, 'server/app.ts')],
          outfile: path.resolve(outDir, 'server-app.mjs'),
          bundle: true,
          platform: 'node',
          format: 'esm',
          target: 'node20',
          packages: 'external',
        });
      },
    }],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
  };
});
