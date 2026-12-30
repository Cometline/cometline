import { afterEach, describe, expect, it, vi } from 'vitest';

const getActiveSessionId = vi.hoisted(() => vi.fn<() => string | null>(() => null));

vi.mock('#lib/active-session.js', () => ({
	getActiveSessionId
}));

import { createWorkspacePathsStore } from './workspace-paths.svelte';

describe('workspace path store', () => {
	afterEach(() => {
		getActiveSessionId.mockReturnValue(null);
	});

	it('stays unreceived until the delivered path arrives, including "/"', () => {
		const store = createWorkspacePathsStore();
		expect(store.workspacePathReceived).toBe(false);
		expect(store.workspacePath).toBe('/');

		store.initializeDefaultWorkspace('/');
		expect(store.workspacePathReceived).toBe(true);
		expect(store.workspacePath).toBe('/');
	});
});
