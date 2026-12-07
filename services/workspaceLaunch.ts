import type { ActiveView } from '../types';

/**
 * Launch gate for Google Workspace screens (ROADMAP E3).
 * Opt-in only: missing or non-true values stay off so new shops cannot
 * start multi-scope Workspace consent by accident.
 */
export function isWorkspaceScreensEnabled(
  profile: { workspaceScreensEnabled?: unknown } | null | undefined
): boolean {
  return profile?.workspaceScreensEnabled === true;
}

/** Drop the Workspace nav entry unless the shop has explicitly enabled it. */
export function filterNavViewsForLaunch<T extends { id: ActiveView }>(
  items: readonly T[],
  profile: { workspaceScreensEnabled?: unknown } | null | undefined
): T[] {
  if (isWorkspaceScreensEnabled(profile)) return [...items];
  return items.filter((item) => item.id !== 'workspace');
}
