// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/state', () => ({ page: { params: {}, url: { pathname: '/mini' } } }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path}` }));
vi.mock('$app/env', () => ({ browser: false }));
const { listRecentWorkspaces, listWorkspaces } = vi.hoisted(() => ({
	listRecentWorkspaces: vi.fn(async () => [] as string[]),
	listWorkspaces: vi.fn(
		async () => [] as Array<{ id: string; path: string; session_count: number }>
	)
}));
vi.mock('#lib/client/cometmind.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/client/cometmind.js')>();
	return { ...actual, listWorkspaces };
});

import MiniSessionSidebar from './MiniSessionSidebar.svelte';
import { shellStore } from '#lib/stores/shell.svelte.js';
import { sessionStore } from '#lib/stores/session.svelte.js';

beforeEach(() => {
	listRecentWorkspaces.mockResolvedValue([]);
	listWorkspaces.mockResolvedValue([]);
	vi.stubGlobal('electronAPI', {
		listRecentWorkspaces,
		filterExistingWorkspacePaths: async (paths: string[]) => paths
	});
	sessionStore.setSessions([]);
});

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
	shellStore.resetWorkspacePaths();
	sessionStore.setSessions([]);
});

describe('mini sidebar workspace groups', () => {
	it('does not load or show "/" while the placeholder path is still set', async () => {
		shellStore.resetWorkspacePaths();
		listRecentWorkspaces.mockResolvedValue(['/keep']);

		const { queryByTitle } = render(MiniSessionSidebar, {
			onClose: () => {},
			onSelectSession: () => {},
			onNewChat: () => {}
		});
		await tick();
		await Promise.resolve();

		expect(listRecentWorkspaces).not.toHaveBeenCalled();
		expect(queryByTitle('/')).toBeNull();

		shellStore.initializeDefaultWorkspace('/Users/me/cometline');
		await waitFor(() => {
			expect(listRecentWorkspaces).toHaveBeenCalled();
		});
		await tick();

		expect(queryByTitle('/')).toBeNull();
		expect(queryByTitle('/Users/me/cometline')).toBeTruthy();
	});

	it('shows a manually added "/" workspace after the real path arrives', async () => {
		shellStore.resetWorkspacePaths();
		listRecentWorkspaces.mockResolvedValue(['/', '/Users/me/cometline']);
		listWorkspaces.mockResolvedValue([{ id: 'root', path: '/', session_count: 0 }]);

		const { queryByTitle } = render(MiniSessionSidebar, {
			onClose: () => {},
			onSelectSession: () => {},
			onNewChat: () => {}
		});
		await tick();
		expect(queryByTitle('/')).toBeNull();

		shellStore.initializeDefaultWorkspace('/Users/me/cometline');
		await waitFor(() => {
			expect(queryByTitle('/')).toBeTruthy();
		});
		expect(queryByTitle('/Users/me/cometline')).toBeTruthy();
	});

	it('loads and shows "/" when the delivered workspace path is "/"', async () => {
		shellStore.resetWorkspacePaths();
		listRecentWorkspaces.mockResolvedValue(['/keep']);
		listWorkspaces.mockResolvedValue([
			{ id: 'keep', path: '/keep', session_count: 0 },
			{ id: 'root', path: '/', session_count: 0 }
		]);

		const { queryByTitle } = render(MiniSessionSidebar, {
			onClose: () => {},
			onSelectSession: () => {},
			onNewChat: () => {}
		});
		await tick();
		expect(listRecentWorkspaces).not.toHaveBeenCalled();
		expect(queryByTitle('/')).toBeNull();

		shellStore.initializeDefaultWorkspace('/');
		await waitFor(() => {
			expect(listRecentWorkspaces).toHaveBeenCalled();
			expect(queryByTitle('/keep')).toBeTruthy();
			expect(queryByTitle('/')).toBeTruthy();
		});
	});

	it('shows the "/" group after switching to "/" with no session open', async () => {
		shellStore.initializeDefaultWorkspace('/Users/me/cometline');
		listRecentWorkspaces.mockResolvedValue(['/Users/me/cometline']);

		const { queryByTitle } = render(MiniSessionSidebar, {
			onClose: () => {},
			onSelectSession: () => {},
			onNewChat: () => {}
		});
		await waitFor(() => {
			expect(queryByTitle('/Users/me/cometline')).toBeTruthy();
		});
		expect(queryByTitle('/')).toBeNull();

		shellStore.commitActiveWorkspace('/');
		await tick();

		expect(queryByTitle('/')).toBeTruthy();
	});
});
