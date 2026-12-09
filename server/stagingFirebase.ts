import type { FirebaseTarget } from '../services/firebaseTarget.ts';

interface StagingServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

/** Called before initializing Admin, listening on any port, or serving the built app. */
export function resolveStagingRuntime(
  target: FirebaseTarget, env: NodeJS.ProcessEnv, readBuildMarker: () => string,
): StagingServiceAccount | null {
  let marker: string | undefined;
  try {
    marker = readBuildMarker();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new Error('Unable to read Shonchoy Firebase build marker.', { cause: err });
    }
  }
  if (target.mode !== 'hosted' || !target.staging) {
    if (marker !== undefined || env.SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON) {
      throw new Error('Refusing staging assets or Admin credentials outside a staging runtime.');
    }
    return null;
  }
  let built;
  try {
    built = JSON.parse(marker ?? '');
  } catch {
    throw new Error('Staging requires a matching browser build marker. Rebuild with the staging target.');
  }
  if (built?.projectId !== target.projectId || built?.databaseId !== target.firestoreDatabaseId) {
    throw new Error('Staging browser and Admin Firebase project/database do not match.');
  }
  for (const key of ['GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT']) {
    if (env[key] && env[key] !== target.projectId) {
      throw new Error('Staging Firebase conflicts with the runtime project environment.');
    }
  }
  let serviceAccount;
  try {
    serviceAccount = JSON.parse(env.SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON ?? '');
  } catch {
    throw new Error('Dedicated staging Admin credential is missing or invalid JSON.');
  }
  if (serviceAccount?.type !== 'service_account' || serviceAccount?.project_id !== target.projectId ||
      typeof serviceAccount.client_email !== 'string' ||
      !serviceAccount.client_email.endsWith(`@${target.projectId}.iam.gserviceaccount.com`) ||
      typeof serviceAccount.private_key !== 'string' ||
      !serviceAccount.private_key.startsWith('-----BEGIN PRIVATE KEY-----')) {
    throw new Error('Staging Admin credential must belong to the dedicated staging Firebase project.');
  }
  // Vercel "Sensitive" env JSON often stores PEM newlines as the two-char sequence \n.
  const privateKey = serviceAccount.private_key.includes('\\n')
    ? serviceAccount.private_key.replace(/\\n/g, '\n')
    : serviceAccount.private_key;
  return { projectId: target.projectId, clientEmail: serviceAccount.client_email, privateKey };
}
