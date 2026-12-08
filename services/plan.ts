import type { PlanAccess } from '../domain/plan';
import { auth } from './firebase';

/**
 * Read the owner's plan state from the server. The server is the only source
 * of truth: the browser cannot write `users/{uid}/plan`.
 */
export async function fetchPlanAccess(): Promise<PlanAccess> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in to read your subscription status.');
  }
  const idToken = await user.getIdToken();
  const response = await fetch('/api/v1/plan', {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  const payload = (await response.json().catch(() => ({}))) as Partial<PlanAccess> & {
    error?: string;
  };
  if (!response.ok) {
    throw new Error(payload.error || `Plan status failed (${response.status})`);
  }
  return payload as PlanAccess;
}
