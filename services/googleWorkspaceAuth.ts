import type { GoogleAuthProvider } from 'firebase/auth';

export type WorkspaceWorkflow =
  | 'gmailPdf'
  | 'invoiceBackup'
  | 'docsExport'
  | 'reminders'
  | 'all';

export interface WorkspaceScopeDescriptor {
  scope: string;
  product: string;
  summary: string;
  workflows: readonly WorkspaceWorkflow[];
}

/**
 * Canonical OAuth2 scopes provisioned for Shonchoy's Google Workspace integration.
 * Follows least-privilege guidelines matching `set_up_oauth` configuration.
 */
export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/tasks',
] as const;

export type WorkspaceScope = (typeof WORKSPACE_SCOPES)[number];

export const WORKSPACE_SCOPE_CATALOG: readonly WorkspaceScopeDescriptor[] = [
  {
    scope: 'https://www.googleapis.com/auth/drive.file',
    product: 'Google Drive',
    summary: 'Create backup folder and store app-created invoice JSON backups.',
    workflows: ['invoiceBackup', 'docsExport', 'all'],
  },
  {
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    product: 'Google Sheets',
    summary: 'Create, sync, and read ledger tabs (Invoices, Inventory, Customers, Payments).',
    workflows: ['invoiceBackup', 'all'],
  },
  {
    scope: 'https://www.googleapis.com/auth/documents',
    product: 'Google Docs',
    summary: 'Generate formatted Google Doc invoices and business summary reports.',
    workflows: ['docsExport', 'all'],
  },
  {
    scope: 'https://www.googleapis.com/auth/gmail.send',
    product: 'Gmail',
    summary: 'Send invoice emails with PDF attachments from the signed-in user account.',
    workflows: ['gmailPdf', 'all'],
  },
  {
    scope: 'https://www.googleapis.com/auth/calendar.events',
    product: 'Google Calendar',
    summary: 'Schedule payment due reminders and store follow-ups.',
    workflows: ['reminders', 'all'],
  },
  {
    scope: 'https://www.googleapis.com/auth/tasks',
    product: 'Google Tasks',
    summary: 'Track collection follow-ups and low-stock replenishment checklists.',
    workflows: ['reminders', 'all'],
  },
] as const;

export function getConfiguredWorkspaceScopes(): readonly WorkspaceScope[] {
  return WORKSPACE_SCOPES;
}

export function getWorkspaceScopesForWorkflow(
  workflow: WorkspaceWorkflow
): WorkspaceScope[] {
  if (workflow === 'all') {
    return [...WORKSPACE_SCOPES];
  }
  return WORKSPACE_SCOPE_CATALOG.filter((item) =>
    item.workflows.includes(workflow)
  ).map((item) => item.scope as WorkspaceScope);
}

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

export function hasAllScopesForWorkflow(
  grantedScopes: readonly string[],
  workflow: WorkspaceWorkflow
): boolean {
  const required = getWorkspaceScopesForWorkflow(workflow);
  const grantedSet = new Set(grantedScopes.map((s) => s.trim()));
  return required.every((scope) => grantedSet.has(scope));
}
