import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterNavViewsForLaunch,
  isWorkspaceScreensEnabled,
} from '../services/workspaceLaunch.ts';

test('new and legacy shops treat Workspace screens as off', () => {
  assert.equal(isWorkspaceScreensEnabled(null), false);
  assert.equal(isWorkspaceScreensEnabled(undefined), false);
  assert.equal(isWorkspaceScreensEnabled({}), false);
  assert.equal(isWorkspaceScreensEnabled({ workspaceScreensEnabled: false }), false);
  assert.equal(isWorkspaceScreensEnabled({ workspaceScreensEnabled: undefined }), false);
  // Non-boolean truthy values must not enable consent surfaces.
  assert.equal(isWorkspaceScreensEnabled({ workspaceScreensEnabled: 1 }), false);
  assert.equal(isWorkspaceScreensEnabled({ workspaceScreensEnabled: 'true' }), false);
});

test('explicit true enables Workspace screens', () => {
  assert.equal(isWorkspaceScreensEnabled({ workspaceScreensEnabled: true }), true);
});

test('nav hides workspace until the shop opts in', () => {
  const items = [
    { id: 'overview' },
    { id: 'workspace' },
    { id: 'account' },
  ];
  assert.deepEqual(
    filterNavViewsForLaunch(items, { workspaceScreensEnabled: false }).map((i) => i.id),
    ['overview', 'account']
  );
  assert.deepEqual(
    filterNavViewsForLaunch(items, null).map((i) => i.id),
    ['overview', 'account']
  );
  assert.deepEqual(
    filterNavViewsForLaunch(items, { workspaceScreensEnabled: true }).map((i) => i.id),
    ['overview', 'workspace', 'account']
  );
});
