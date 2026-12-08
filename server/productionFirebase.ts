import {
  HOSTED_PROJECT_ID,
  type FirebaseTarget,
} from '../services/firebaseTarget.ts';
import hostedConfig from '../firebase-applet-config.json' with { type: 'json' };

interface ProductionServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

/**
 * Fail-closed production Admin loader (roadmap B5).
 * Hosted non-staging runtimes must supply SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON
 * for the production project; ADC alone is not accepted on Vercel.
 */
export function resolveProductionRuntime(
  target: FirebaseTarget,
  env: NodeJS.ProcessEnv,
  readBuildMarker: () => string,
): ProductionServiceAccount | null {
  let marker: string | undefined;
  try {
    marker = readBuildMarker();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new Error('Unable to read Shonchoy Firebase production build marker.', { cause: err });
    }
  }

  const isProductionHosted =
    target.mode === 'hosted' && !target.staging && target.projectId === HOSTED_PROJECT_ID;

  if (!isProductionHosted) {
    // Leftover dist/shonchoy-production-target.json after a local `npm run build` is
    // normal; only the production Admin secret must never leak into emulator/dev.
    if (env.SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON) {
      throw new Error('Refusing production Admin credentials outside a production runtime.');
    }
    return null;
  }

  let built;
  try {
    built = JSON.parse(marker ?? '');
  } catch {
    throw new Error('Production requires a matching browser build marker. Rebuild with the production target.');
  }
  const expectedDatabaseId = target.firestoreDatabaseId ?? hostedConfig.firestoreDatabaseId;
  if (built?.projectId !== target.projectId || built?.databaseId !== expectedDatabaseId) {
    throw new Error('Production browser and Admin Firebase project/database do not match.');
  }
  for (const key of ['GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT']) {
    if (env[key] && env[key] !== target.projectId) {
      throw new Error('Production Firebase conflicts with the runtime project environment.');
    }
  }
  if (env.SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON) {
    throw new Error('Refusing staging Admin credentials on the production runtime.');
  }

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(env.SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON ?? '');
  } catch {
    throw new Error('Dedicated production Admin credential is missing or invalid JSON.');
  }
  if (
    serviceAccount?.type !== 'service_account' ||
    serviceAccount?.project_id !== HOSTED_PROJECT_ID ||
    serviceAccount.project_id !== target.projectId ||
    typeof serviceAccount.client_email !== 'string' ||
    !serviceAccount.client_email.endsWith(`@${HOSTED_PROJECT_ID}.iam.gserviceaccount.com`) ||
    typeof serviceAccount.private_key !== 'string' ||
    !serviceAccount.private_key.startsWith('-----BEGIN PRIVATE KEY-----')
  ) {
    throw new Error('Production Admin credential must belong to the production Firebase project.');
  }

  return {
    projectId: target.projectId,
    clientEmail: serviceAccount.client_email,
    privateKey: serviceAccount.private_key,
  };
}
