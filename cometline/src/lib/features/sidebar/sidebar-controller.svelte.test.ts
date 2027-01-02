// @vitest-environment jsdom
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session, TerminalStatus } from '#lib/types.js';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path}` }));
vi.mock('$app/env', () => ({ browser: false }));
const api = vi.hoisted(() => ({
	listWorkspaces: vi.fn(),
	deleteWorkspace: vi.fn(),
	deleteSession: vi.fn(),
	updateSession: vi.fn(),
	listRecentWorkspaces: vi.fn(),
	removeRecentWorkspacePath: vi.fn(),
	createTerminal: vi.fn(),
	removeTerminal: vi.fn()
}));
vi.mock('#lib/client/cometmind.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/client/cometmind.js')>();
	const { listWorkspaces, deleteWorkspace, deleteSession, updateSession } = api;
	return { ...actual, listWorkspaces, deleteWorkspace, deleteSession, updateSession };
});

import { CometMindApiError } from '#lib/client/cometmind.js';
import { appToastStore } from '#lib/stores/app-toasts.svelte.js';
import { foreground } from '#lib/stores/foreground.svelte.js';
import { sessionStore } from '#lib/stores/session.svelte.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { shellStore } from '#lib/stores/shell.svelte.js';
import { terminalStore } from '#lib/stores/terminal.svelte.js';
import { createSidebarController, type SidebarController } from './sidebar-controller.svelte';

function session(id: string, workspacePath = '/repo', overrides: Partial<Session> = {}): Session {
	return {
		id,
		workspace_id: workspacePath,
		workspace_path: workspacePath,
		title: id,
		model_id: 'model',
		provider_id: 'provider',
		status: 'active',
		origin: 'user',
		agent_mode: 'auto',
		pinned: false,
		running: false,
		created_at: 0,
		updated_at: 0,
		token_usage: { input_tokens: 0, output_tokens: 0, cache_read: 0, cache_write: 0 },
		...overrides
	};
}

const discord = (id: string) =>
	session(id, '/repo', { gateway: { platform: 'discord', channel_id: '1', thread_id: '' } });

const navigation = { openSession: vi.fn(), startChat: vi.fn() };
let sidebar: SidebarController;
let dispose: () => void;

async function settle() {
	flushSync();
	await new Promise((resolve) => setTimeout(resolve, 0));
	flushSync();
}

async function mount(path?: string) {
	if (path) shellStore.initializeDefaultWorkspace(path);
	dispose = $effect.root(() => {
		sidebar = createSidebarController(navigation);
	});
	await settle();
}

const sections = () => sidebar.sectionsFor();
const paths = () => sections().workspaces.map((group) => group.workspacePath);
function group(path: string) {
	const found = sections().workspaces.find((item) => item.workspacePath === path);
	if (!found) throw new Error(`no workspace group ${path}`);
	return found;
}

async function startTerminal(sessionId: string, status: TerminalStatus) {
	api.createTerminal.mockResolvedValue({
		sessionId,
		status,
		exitCode: null,
		generation: 1,
		shell: 'sh',
		output: ''
	});
	await terminalStore.start(sessionId, '/repo');
}

beforeEach(() => {
	vi.resetAllMocks();
	api.listWorkspaces.mockResolvedValue([]);
	api.listRecentWorkspaces.mockResolvedValue([]);
	api.removeRecentWorkspacePath.mockResolvedValue({ removed: true });
	api.removeTerminal.mockResolvedValue(true);
	api.deleteWorkspace.mockResolvedValue(undefined);
	api.deleteSession.mockResolvedValue(undefined);
	vi.stubGlobal('electronAPI', {
		listRecentWorkspaces: api.listRecentWorkspaces,
		removeRecentWorkspacePath: api.removeRecentWorkspacePath,
		filterExistingWorkspacePaths: async (list: string[]) => list,
		createTerminal: api.createTerminal,
		removeTerminal: api.removeTerminal
	});
	settingsStore.settings.app.confirmBeforeDeletingChats = true;
});

afterEach(async () => {
	dispose?.();
	for (const id of terminalStore.sessionIds) await terminalStore.remove(id);
	for (const toast of appToastStore.toasts) appToastStore.dismiss(toast.id);
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	foreground.preview = null;
	sessionStore.selectSession(null);
	sessionStore.setSessions([]);
	shellStore.resetWorkspacePaths();
});

describe('workspace loading', () => {
	it('does not load or show the placeholder "/" until the real path arrives', async () => {
		api.listRecentWorkspaces.mockResolvedValue(['/keep']);
		await mount();
		expect(api.listRecentWorkspaces).not.toHaveBeenCalled();
		expect(paths()).toEqual([]);
		expect(sections().isEmpty).toBe(true);

		shellStore.initializeDefaultWorkspace('/Users/me/cometline');
		await settle();
		expect(api.listRecentWorkspaces).toHaveBeenCalledOnce();
		expect(paths()).toEqual(['/Users/me/cometline', '/keep']);
		expect(sections().isEmpty).toBe(false);
	});

	it('shows a manually added "/" workspace after the real path arrives', async () => {
		api.listRecentWorkspaces.mockResolvedValue(['/', '/Users/me/cometline']);
		api.listWorkspaces.mockResolvedValue([{ id: 'root', path: '/', session_count: 0 }]);
		await mount();
		expect(paths()).toEqual([]);

		shellStore.initializeDefaultWorkspace('/Users/me/cometline');
		await settle();
		expect(paths()).toEqual(['/Users/me/cometline', '/']);
	});

	it('loads and shows "/" when the delivered workspace path is "/"', async () => {
		api.listWorkspaces.mockResolvedValue([{ id: 'keep', path: '/keep', session_count: 0 }]);
		await mount();
		expect(api.listWorkspaces).not.toHaveBeenCalled();

		shellStore.initializeDefaultWorkspace('/');
		await settle();
		expect(paths()).toEqual(['/', '/keep']);
	});

	it('shows the new group and reloads after switching workspace', async () => {
		api.listRecentWorkspaces.mockResolvedValue(['/Users/me/cometline']);
		await mount('/Users/me/cometline');

		shellStore.commitActiveWorkspace('/');
		expect(paths()).toEqual(['/', '/Users/me/cometline']);
		await settle();
		expect(api.listRecentWorkspaces).toHaveBeenCalledTimes(2);
	});

	it('falls back to the current workspace when loading fails', async () => {
		api.listRecentWorkspaces.mockResolvedValueOnce(['/keep']);
		await mount('/repo');
		expect(paths()).toContain('/keep');

		api.listRecentWorkspaces.mockRejectedValueOnce(new Error('ipc down'));
		shellStore.commitActiveWorkspace('/other');
		await settle();
		expect(paths()).toEqual(['/other']);
	});
});

describe('search and grouping', () => {
	it('splits pinned, workspace and Discord chats and filters by title', async () => {
		sessionStore.setSessions([
			session('alpha'),
			session('beta', '/repo', { pinned: true }),
			discord('gamma')
		]);
		await mount('/repo');
		expect(sections().pinned?.sessions.map((s) => s.id)).toEqual(['beta']);
		expect(group('/repo').sessions.map((s) => s.id)).toEqual(['alpha']);
		expect(sections().discord).toMatchObject({ active: false });

		shellStore.setSidebarOrderDiscordActive(true);
		expect(sections().discord?.active).toBe(true);

		sidebar.searchQuery = '  ALP ';
		expect(sidebar.searching).toBe(true);
		expect(group('/repo').sessions.map((s) => s.id)).toEqual(['alpha']);
		expect(sections().pinned).toBeNull();
		expect(sections().discord).toBeNull();
	});

	it('builds sections for a previewed space', async () => {
		sessionStore.setSessions([session('mine')]);
		foreground.preview = { id: 'souma', sessions: [session('theirs', '/elsewhere')] };
		await mount();
		expect(sidebar.sectionsFor('souma').workspaces.map((g) => g.workspacePath)).toEqual([
			'/elsewhere'
		]);
		expect(paths()).toEqual(['/repo']);
	});
});

describe('collapse', () => {
	it('starts Discord collapsed and other groups open, and remembers toggles', async () => {
		sessionStore.setSessions([
			session('alpha'),
			session('beta', '/repo', { pinned: true }),
			discord('gamma')
		]);
		await mount('/repo');
		expect(group('/repo').collapsed).toBe(false);
		expect(sections().pinned?.collapsed).toBe(false);
		expect(sections().discord?.collapsed).toBe(true);

		group('/repo').toggle();
		sections().pinned?.toggle();
		sections().discord?.toggle();
		expect(group('/repo').collapsed).toBe(true);
		expect(sections().pinned?.collapsed).toBe(true);
		expect(sections().discord?.collapsed).toBe(false);

		group('/repo').toggle();
		expect(group('/repo').collapsed).toBe(false);
	});

	it('expands matches while searching and restores the choice afterwards', async () => {
		sessionStore.setSessions([session('alpha')]);
		await mount('/repo');
		group('/repo').toggle();

		sidebar.searchQuery = 'alp';
		expect(group('/repo').collapsed).toBe(false);
		sidebar.searchQuery = '';
		expect(group('/repo').collapsed).toBe(true);
	});

	it('keeps empty groups collapsed', async () => {
		await mount('/repo');
		expect(group('/repo').collapsed).toBe(true);
		sidebar.searchQuery = 'alp';
		expect(group('/repo').collapsed).toBe(true);
	});
});

describe('workspace deletion', () => {
	it('removes an empty workspace after confirmation and keeps it hidden', async () => {
		api.listRecentWorkspaces.mockResolvedValue(['/work/empty']);
		await mount('/repo');

		group('/work/empty').requestDelete();
		expect(sidebar.confirmation).toEqual({ kind: 'workspace', label: 'empty' });
		expect(api.deleteWorkspace).not.toHaveBeenCalled();

		await sidebar.confirm();
		expect(sidebar.confirmation).toBeNull();
		expect(api.deleteWorkspace).toHaveBeenCalledWith('/work/empty');
		expect(api.removeRecentWorkspacePath).toHaveBeenCalledWith('/work/empty');
		expect(paths()).toEqual(['/repo']);

		shellStore.commitActiveWorkspace('/other');
		await settle();
		expect(paths()).toEqual(['/other']);
	});

	it('does nothing when cancelled', async () => {
		await mount('/repo');
		group('/repo').requestDelete();
		sidebar.cancel();
		await sidebar.confirm();
		expect(api.deleteWorkspace).not.toHaveBeenCalled();
		expect(paths()).toEqual(['/repo']);
	});

	it('refuses workspaces occupied by pinned or filtered-out chats', async () => {
		api.listRecentWorkspaces.mockResolvedValue(['/pinned']);
		sessionStore.setSessions([session('alpha'), session('beta', '/pinned', { pinned: true })]);
		await mount('/repo');
		sidebar.searchQuery = 'no match';
		for (const path of ['/repo', '/pinned']) {
			expect(group(path).canDelete).toBe(false);
			group(path).requestDelete();
			expect(sidebar.confirmation).toBeNull();
		}
	});

	it('rechecks occupancy when confirming', async () => {
		await mount('/repo');
		group('/repo').requestDelete();
		sessionStore.setSessions([session('late')]);
		await sidebar.confirm();
		expect(api.deleteWorkspace).not.toHaveBeenCalled();
	});

	it.each([
		[
			new CometMindApiError(409, 'workspace_has_sessions', 'busy'),
			'This workspace still has chats, so it was not removed.'
		],
		[new Error('disk on fire'), 'disk on fire']
	])('keeps the group, reloads and reports %s', async (error, message) => {
		api.deleteWorkspace.mockRejectedValue(error);
		await mount('/repo');
		group('/repo').requestDelete();
		await sidebar.confirm();

		expect(paths()).toEqual(['/repo']);
		expect(api.removeRecentWorkspacePath).not.toHaveBeenCalled();
		expect(api.listRecentWorkspaces).toHaveBeenCalledTimes(2);
		expect(appToastStore.toasts.map((toast) => toast.label)).toEqual([message]);
	});
});

describe('session actions', () => {
	const first = session('first', '/repo', { updated_at: 2 });
	const second = session('second', '/repo', { updated_at: 1 });

	beforeEach(() => {
		sessionStore.setSessions([first, second]);
	});

	it('deletes a chat after confirmation without navigating away', async () => {
		sessionStore.selectSession(first);
		await mount('/repo');
		await sidebar.removeSession(second);
		expect(sidebar.confirmation).toEqual({ kind: 'session', title: 'second' });
		expect(api.deleteSession).not.toHaveBeenCalled();

		const done = sidebar.confirm();
		expect(sidebar.deletingID).toBe('second');
		await done;
		expect(sidebar.deletingID).toBeNull();
		expect(api.deleteSession).toHaveBeenCalledWith('second');
		expect(group('/repo').sessions.map((s) => s.id)).toEqual(['first']);
		expect(navigation.openSession).not.toHaveBeenCalled();
	});

	it('replaces the deleted current chat, then starts a new one when none remain', async () => {
		settingsStore.settings.app.confirmBeforeDeletingChats = false;
		sessionStore.selectSession(first);
		await mount('/repo');

		await sidebar.removeSession(first);
		expect(navigation.openSession).toHaveBeenCalledWith(
			expect.objectContaining({ id: 'second' })
		);

		sessionStore.selectSession(second);
		await sidebar.removeSession(second);
		expect(navigation.startChat).toHaveBeenCalledOnce();
	});

	it('remembers the choice to stop asking', async () => {
		const save = vi.spyOn(settingsStore, 'savePreferences').mockResolvedValue(undefined);
		await mount('/repo');
		await sidebar.removeSession(first);
		await sidebar.confirmWithoutAskingAgain();
		expect(save).toHaveBeenCalledWith({ confirmBeforeDeletingChats: false });
		expect(api.deleteSession).toHaveBeenCalledWith('first');
	});

	it('always confirms before ending a running terminal', async () => {
		settingsStore.settings.app.confirmBeforeDeletingChats = false;
		await startTerminal('first', 'running');
		await mount('/repo');

		await sidebar.removeSession(first);
		expect(sidebar.confirmation).toEqual({ kind: 'terminal' });
		expect(api.removeTerminal).not.toHaveBeenCalled();

		await sidebar.confirm();
		expect(api.removeTerminal).toHaveBeenCalledWith('first');
		expect(api.deleteSession).toHaveBeenCalledWith('first');
	});

	it('clears an exited terminal before asking', async () => {
		await startTerminal('first', 'exited');
		await mount('/repo');
		await sidebar.removeSession(first);
		expect(api.removeTerminal).toHaveBeenCalledWith('first');
		expect(sidebar.confirmation?.kind).toBe('session');
	});

	it('pins a chat and moves it to the pinned section', async () => {
		api.updateSession.mockResolvedValue({ ...first, pinned: true });
		await mount('/repo');
		const done = sidebar.togglePinSession(first);
		expect(sidebar.pinningID).toBe('first');
		await done;
		expect(sidebar.pinningID).toBeNull();
		expect(api.updateSession).toHaveBeenCalledWith('first', { pinned: true });
		expect(sections().pinned?.sessions.map((s) => s.id)).toEqual(['first']);
	});

	it('renames a chat from the context menu', async () => {
		api.updateSession.mockResolvedValue({ ...first, title: 'Renamed' });
		await mount('/repo');
		sidebar.openContextMenu(first, new MouseEvent('contextmenu', { clientX: 4, clientY: 8 }));
		expect(sidebar.contextMenu).toMatchObject({ x: 4, y: 8 });
		sidebar.closeContextMenu();
		expect(sidebar.contextMenu).toBeNull();

		sidebar.startRename(first);
		expect(sidebar.renaming).toBe(true);
		expect(sidebar.renameTitle).toBe('first');
		sidebar.renameTitle = ' Renamed ';
		await sidebar.confirmRename();
		expect(api.updateSession).toHaveBeenCalledWith('first', { title: 'Renamed' });
		expect(sidebar.renaming).toBe(false);
	});
});
