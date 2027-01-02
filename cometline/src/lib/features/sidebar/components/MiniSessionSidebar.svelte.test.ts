// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '#lib/types.js';

vi.mock('$app/state', () => ({ page: { params: {}, url: { pathname: '/mini' } } }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path}` }));
vi.mock('$app/env', () => ({ browser: false }));
const mocks = vi.hoisted(() => ({
	listRecentWorkspaces: vi.fn(async () => [] as string[]),
	listWorkspaces: vi.fn(async () => []),
	deleteSession: vi.fn(async (_id: string) => {}),
	navigateMiniToSession: vi.fn(async (_session: Session) => {}),
	createMiniWindowSession: vi.fn(async () => {})
}));
vi.mock('#lib/client/cometmind.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/client/cometmind.js')>();
	return {
		...actual,
		listWorkspaces: mocks.listWorkspaces,
		deleteSession: mocks.deleteSession
	};
});
vi.mock('#lib/features/shell/mini-window-session.js', () => ({
	navigateMiniToSession: mocks.navigateMiniToSession,
	createMiniWindowSession: mocks.createMiniWindowSession
}));

import MiniSessionSidebar from './MiniSessionSidebar.svelte';
import { shellStore } from '#lib/stores/shell.svelte.js';
import { sessionStore } from '#lib/stores/session.svelte.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';

function session(id: string, updated_at = 0): Session {
	return {
		id,
		workspace_id: 'repo',
		workspace_path: '/repo',
		title: id,
		model_id: 'model',
		provider_id: 'provider',
		status: 'active',
		origin: 'user',
		agent_mode: 'auto',
		pinned: false,
		running: false,
		created_at: 0,
		updated_at,
		token_usage: { input_tokens: 0, output_tokens: 0, cache_read: 0, cache_write: 0 }
	};
}

const props = { onClose: vi.fn(), onSelectSession: vi.fn(), onNewChat: vi.fn() };
const morning = session('morning', 2);
const evening = session('evening', 1);

beforeEach(() => {
	HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
		this.open = true;
	};
	HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
		this.open = false;
	};
	mocks.listRecentWorkspaces.mockResolvedValue([]);
	vi.stubGlobal('electronAPI', {
		listRecentWorkspaces: mocks.listRecentWorkspaces,
		filterExistingWorkspacePaths: async (paths: string[]) => paths
	});
	settingsStore.settings.app.confirmBeforeDeletingChats = true;
	shellStore.initializeDefaultWorkspace('/repo');
	sessionStore.setSessions([morning, evening]);
	sessionStore.selectSession(morning);
});

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
	shellStore.resetWorkspacePaths();
	sessionStore.setSessions([]);
});

describe('mini sidebar', () => {
	it('renders sessions and wires search, collapse and navigation', async () => {
		mocks.listRecentWorkspaces.mockResolvedValue(['/empty']);
		const { findByTitle, getByRole, getByText, getByTitle, queryByRole, queryByText } = render(
			MiniSessionSidebar,
			props
		);
		expect(await findByTitle('/empty')).toBeTruthy();

		await fireEvent.click(getByText('evening'));
		expect(props.onSelectSession).toHaveBeenCalledWith(
			expect.objectContaining({ id: 'evening' })
		);
		await fireEvent.click(getByRole('button', { name: 'New chat' }));
		expect(props.onNewChat).toHaveBeenLastCalledWith();
		await fireEvent.click(getByRole('button', { name: 'New chat in repo' }));
		expect(props.onNewChat).toHaveBeenLastCalledWith('/repo');

		await fireEvent.contextMenu(getByText('evening'));
		expect(queryByRole('menu')).toBeNull();

		await fireEvent.input(getByRole('searchbox'), { target: { value: 'morn' } });
		expect(queryByText('evening')).toBeNull();

		await fireEvent.input(getByRole('searchbox'), { target: { value: '' } });
		await fireEvent.click(getByTitle('/repo'));
		expect(queryByText('morning')).toBeNull();
	});

	it('closes and opens the next chat after deleting the current one', async () => {
		const { getByRole } = render(MiniSessionSidebar, props);
		await fireEvent.click(getByRole('button', { name: 'Delete morning' }));
		await fireEvent.click(getByRole('button', { name: 'Delete' }));

		await waitFor(() =>
			expect(mocks.navigateMiniToSession).toHaveBeenCalledWith(
				expect.objectContaining({ id: 'evening' })
			)
		);
		expect(mocks.deleteSession).toHaveBeenCalledWith('morning');
		expect(props.onClose).toHaveBeenCalledOnce();
		expect(props.onSelectSession).not.toHaveBeenCalled();
	});
});
