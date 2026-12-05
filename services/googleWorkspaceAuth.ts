import type { GoogleAuthProvider } from 'firebase/auth';

export const WORKSPACE_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;

export function applyWorkspaceScopesToProvider(
  provider: GoogleAuthProvider
): GoogleAuthProvider {
  for (const scope of WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  return provider;
}

export function assertWorkspaceTokenPresent(
  token: string | null | undefined,
  workflowLabel = 'Google Workspace'
): string {
  const trimmed = typeof token === 'string' ? token.trim() : '';
  if (!trimmed) {
    throw new Error(
      `${workflowLabel} session token is missing. Please reconnect with Google to authorize access.`
    );
  }
  return trimmed;
}
