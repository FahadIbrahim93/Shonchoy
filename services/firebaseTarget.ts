import hostedConfig from '../firebase-applet-config.json' with { type: 'json' };

/** Hosted project that local and dev processes must not select on their own. */
export const HOSTED_PROJECT_ID = 'gen-lang-client-0316658005';

export const STAGING_MARKER_FILE = 'shonchoy-staging-target.json';
export const PRODUCTION_MARKER_FILE = 'shonchoy-production-target.json';

export const DEMO_PROJECT_ID = 'demo-shonchoy';
export const DEFAULT_FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
export const DEFAULT_AUTH_EMULATOR_HOST = '127.0.0.1:9099';

const HOSTED_OPT_IN = '1';
const BLOCKED_EMULATOR_HOST_MARKERS = [
  'googleapis.com',
  'firebaseio.com',
  'firebaseapp.com',
  'firebasestorage.app',
  HOSTED_PROJECT_ID,
];

export interface FirebaseEnv {
  NODE_ENV?: string;
  VERCEL_ENV?: string;
  SHONCHOY_FIREBASE_TARGET?: string;
  SHONCHOY_STAGING_PROJECT_ID?: string;
  SHONCHOY_STAGING_DATABASE_ID?: string;
  SHONCHOY_STAGING_CLIENT_CONFIG?: string;
  SHONCHOY_ALLOW_HOSTED_FIREBASE?: string;
  FIRESTORE_EMULATOR_HOST?: string;
  FIREBASE_AUTH_EMULATOR_HOST?: string;
}

export interface FirebaseClientConfig {
  apiKey: string;
  appId: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
  firestoreDatabaseId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}

export interface InjectedFirebaseEnv {
  nodeEnv?: string;
  stageProjectId?: string;
  stageDatabaseId?: string;
  stageClientConfig?: string;
  allowHosted?: string;
  firestoreEmulatorHost?: string;
  authEmulatorHost?: string;
}

type HostedFirebaseTarget = {
  mode: 'hosted';
  projectId: string;
  firestoreDatabaseId?: string;
  explicitHostedOptIn: boolean;
  staging?: true;
  clientConfig: FirebaseClientConfig;
};

type EmulatorFirebaseTarget = {
  mode: 'emulator';
  projectId: string;
  firestoreEmulatorHost: string;
  authEmulatorHost: string;
  explicitHostedOptIn: false;
  clientConfig: FirebaseClientConfig;
};

export type FirebaseTarget = HostedFirebaseTarget | EmulatorFirebaseTarget;

export function firebaseClientDefines(
  mode: string,
  env: FirebaseEnv = {}
): Record<string, string> {
  const production = mode === 'production' || mode === 'staging';
  const target = resolveFirebaseTarget({
    ...env,
    NODE_ENV: production ? 'production' : 'development',
    SHONCHOY_FIREBASE_TARGET: mode === 'staging' ? 'staging' : env.SHONCHOY_FIREBASE_TARGET,
  });
  const staging = target.mode === 'hosted' && target.staging ? target : undefined;
  const exposed = (value: string | undefined) => JSON.stringify(production ? '' : (value ?? ''));
  // Quoted keys so Vite's define replacement does not rewrite this object.
  return {
    '__SHONCHOY_STAGE_PROJECT_ID__': JSON.stringify(staging?.projectId ?? ''),
    '__SHONCHOY_STAGE_DATABASE_ID__': JSON.stringify(staging?.firestoreDatabaseId ?? ''),
    '__SHONCHOY_STAGE_CLIENT_CONFIG__': JSON.stringify(staging ? JSON.stringify(staging.clientConfig) : ''),
    '__SHONCHOY_NODE_ENV__': JSON.stringify(production ? 'production' : 'development'),
    '__SHONCHOY_ALLOW_HOSTED_FIREBASE__': exposed(env.SHONCHOY_ALLOW_HOSTED_FIREBASE),
    '__SHONCHOY_FIRESTORE_EMULATOR_HOST__': exposed(env.FIRESTORE_EMULATOR_HOST),
    '__SHONCHOY_AUTH_EMULATOR_HOST__': exposed(env.FIREBASE_AUTH_EMULATOR_HOST),
  };
}

/** Vite injections win. An absent injection falls back to the Node environment. */
export function firebaseEnvFromInjection(
  injected: InjectedFirebaseEnv,
  fallback: FirebaseEnv = {}
): FirebaseEnv {
  if (!injected.nodeEnv) return fallback;
  return {
    NODE_ENV: injected.nodeEnv,
    ...(injected.stageProjectId || injected.stageDatabaseId || injected.stageClientConfig ? {
      SHONCHOY_FIREBASE_TARGET: 'staging',
      SHONCHOY_STAGING_PROJECT_ID: injected.stageProjectId,
      SHONCHOY_STAGING_DATABASE_ID: injected.stageDatabaseId,
      SHONCHOY_STAGING_CLIENT_CONFIG: injected.stageClientConfig,
    } : {}),
    SHONCHOY_ALLOW_HOSTED_FIREBASE: injected.allowHosted,
    FIRESTORE_EMULATOR_HOST: injected.firestoreEmulatorHost,
    FIREBASE_AUTH_EMULATOR_HOST: injected.authEmulatorHost,
  };
}

export function resolveFirebaseTarget(env: FirebaseEnv): FirebaseTarget {
  const production = env.NODE_ENV === 'production';
  const allowHosted = env.SHONCHOY_ALLOW_HOSTED_FIREBASE === HOSTED_OPT_IN;
  const deployTarget = env.SHONCHOY_FIREBASE_TARGET;
  if (deployTarget && deployTarget !== 'staging' && deployTarget !== 'production') {
    throw new Error('Invalid SHONCHOY_FIREBASE_TARGET.');
  }
  const stagingConfigured = env.SHONCHOY_STAGING_PROJECT_ID || env.SHONCHOY_STAGING_DATABASE_ID || env.SHONCHOY_STAGING_CLIENT_CONFIG;
  if (deployTarget === 'staging') {
    if (!production || allowHosted || present(env.FIRESTORE_EMULATOR_HOST) || present(env.FIREBASE_AUTH_EMULATOR_HOST)) {
      throw new Error('Staging Firebase requires a production build/runtime without emulator hosts or hosted opt-in.');
    }
    return resolveStagingFirebaseTarget(env);
  }
  if (stagingConfigured || env.VERCEL_ENV === 'preview') {
    throw new Error('A staging/preview build must explicitly select SHONCHOY_FIREBASE_TARGET=staging.');
  }
  if (production) return hostedTarget(false);

  const firestoreHost = present(env.FIRESTORE_EMULATOR_HOST);
  const authHost = present(env.FIREBASE_AUTH_EMULATOR_HOST);
  if (allowHosted) {
    if (firestoreHost || authHost) {
      throw new Error(
        'SHONCHOY_ALLOW_HOSTED_FIREBASE=1 cannot be combined with FIRESTORE_EMULATOR_HOST or FIREBASE_AUTH_EMULATOR_HOST. Unset the emulator variables to use the hosted Firebase project, or unset SHONCHOY_ALLOW_HOSTED_FIREBASE to stay on the local emulators.'
      );
    }
    return hostedTarget(true);
  }

  const firestoreEmulatorHost = assertEmulatorHost(
    firestoreHost ?? DEFAULT_FIRESTORE_EMULATOR_HOST,
    'FIRESTORE_EMULATOR_HOST'
  );
  const authEmulatorHost = assertEmulatorHost(
    authHost ?? DEFAULT_AUTH_EMULATOR_HOST,
    'FIREBASE_AUTH_EMULATOR_HOST'
  );
  const demoProjectId: string = DEMO_PROJECT_ID;
  if (demoProjectId === HOSTED_PROJECT_ID || demoProjectId === hostedConfig.projectId) {
    throw new Error('The local Firebase project must not be the hosted project.');
  }

  return {
    mode: 'emulator',
    projectId: DEMO_PROJECT_ID,
    firestoreEmulatorHost,
    authEmulatorHost,
    explicitHostedOptIn: false,
    clientConfig: {
      apiKey: 'demo-shonchoy-api-key',
      appId: 'demo-shonchoy',
      authDomain: 'localhost',
      projectId: DEMO_PROJECT_ID,
    },
  };
}

/** Point Admin SDK environment variables at the emulator and drop hosted credentials. */
export function applyEmulatorEnvironment(
  env: NodeJS.ProcessEnv,
  target: FirebaseTarget
): void {
  if (target.mode !== 'emulator') return;
  const firestoreEmulatorHost = target.firestoreEmulatorHost;
  const authEmulatorHost = target.authEmulatorHost;
  env.FIRESTORE_EMULATOR_HOST = firestoreEmulatorHost;
  env.FIREBASE_AUTH_EMULATOR_HOST = authEmulatorHost;
  env.GCLOUD_PROJECT = target.projectId;
  env.GOOGLE_CLOUD_PROJECT = target.projectId;
  delete env.GOOGLE_APPLICATION_CREDENTIALS;
  delete env.FIREBASE_CONFIG;
  if (
    env.GCLOUD_PROJECT === HOSTED_PROJECT_ID ||
    env.GOOGLE_CLOUD_PROJECT === hostedConfig.projectId ||
    firestoreEmulatorHost.includes(HOSTED_PROJECT_ID) ||
    authEmulatorHost.includes(HOSTED_PROJECT_ID)
  ) {
    throw new Error(
      'Refusing to start a non-production process against the hosted Firebase project. Use the local emulators, or set SHONCHOY_ALLOW_HOSTED_FIREBASE=1.'
    );
  }
}

export function splitEmulatorHost(hostPort: string): { host: string; port: number } {
  const match = /^([^:/\s]+):(\d+)$/.exec(hostPort.trim());
  const port = match ? Number(match[2]) : NaN;
  if (!match || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${hostPort} is not a valid emulator host:port value.`);
  }
  return { host: match[1], port };
}

function hostedTarget(explicitHostedOptIn: boolean): HostedFirebaseTarget {
  return {
    mode: 'hosted',
    projectId: hostedConfig.projectId,
    firestoreDatabaseId: hostedConfig.firestoreDatabaseId,
    explicitHostedOptIn,
    clientConfig: hostedConfig,
  };
}

function present(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function assertEmulatorHost(hostPort: string, name: string): string {
  const { host } = splitEmulatorHost(hostPort);
  const lowered = host.toLowerCase();
  if (BLOCKED_EMULATOR_HOST_MARKERS.some((marker) => lowered.includes(marker))) {
    throw new Error(
      `${name} points at a hosted Firebase endpoint. Non-production Shonchoy stays on the local emulators unless SHONCHOY_ALLOW_HOSTED_FIREBASE=1.`
    );
  }
  return hostPort;
}

function resolveStagingFirebaseTarget(env: FirebaseEnv): HostedFirebaseTarget {
  const projectId = env.SHONCHOY_STAGING_PROJECT_ID;
  const databaseId = env.SHONCHOY_STAGING_DATABASE_ID;
  if (!projectId || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId) ||
      [HOSTED_PROJECT_ID, hostedConfig.projectId, DEMO_PROJECT_ID].includes(projectId)) {
    throw new Error('Staging requires a distinct, valid Firebase project ID.');
  }
  if (!databaseId || !/^(?:\(default\)|[a-z][a-z0-9-]{2,61}[a-z0-9])$/.test(databaseId)) {
    throw new Error('Staging requires an explicit Firestore database ID.');
  }
  let config;
  try {
    config = JSON.parse(env.SHONCHOY_STAGING_CLIENT_CONFIG ?? '');
  } catch {
    throw new Error('Staging Firebase public web config is missing or invalid JSON.');
  }
  if (!config || config.projectId !== projectId || config.authDomain !== `${projectId}.firebaseapp.com` ||
      typeof config.apiKey !== 'string' || !config.apiKey.trim() || config.apiKey === hostedConfig.apiKey ||
      typeof config.appId !== 'string' || !/^1:\d+:web:[a-z0-9]+$/i.test(config.appId) || config.appId === hostedConfig.appId ||
      Object.keys(config).some((key) => !['projectId', 'authDomain', 'apiKey', 'appId'].includes(key))) {
    throw new Error('Staging web config must match the isolated project and contain only projectId, authDomain, apiKey and appId.');
  }
  return {
    mode: 'hosted', staging: true, explicitHostedOptIn: false, projectId,
    firestoreDatabaseId: databaseId,
    clientConfig: { projectId, authDomain: config.authDomain, apiKey: config.apiKey, appId: config.appId },
  };
}
