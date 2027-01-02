// @vitest-environment jsdom
import { rosterWith } from '#lib/personas/roster.test-helper.js';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '#lib/types.js';

vi.mock('$app/state', () => ({ page: { params: {}, url: { pathname: '/' } } }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path}` }));
vi.mock('$app/env', () => ({ browser: false }));
const {
	previewSpace,
	switchSpace,
	sessions,
	listRecentWorkspaces,
	listWorkspaces,
	deleteWorkspace,
	navigateToSession,
	startNewChat
} = vi.hoisted(() => ({
	sessions: [] as Session[],
	deleteWorkspace: vi.fn(async (_path: string) => {}),
	navigateToSession: vi.fn(async (_session: Session) => {}),
	startNewChat: vi.fn(async (_path?: string) => {}),
	previewSpace: vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined),
	switchSpace: vi.fn(async (id: string) => {
		settingsStore.settings.app.personaId = id;
		return true;
	}),
	listRecentWorkspaces: vi.fn(async () => [] as string[]),
	listWorkspaces: vi.fn(
		async () => [] as Array<{ id: string; path: string; session_count: number }>
	)
}));
vi.mock('#lib/client/cometmind.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/client/cometmind.js')>();
	return { ...actual, listWorkspaces, deleteWorkspace };
});
vi.mock('#lib/actions/navigate-to-session.js', () => ({ navigateToSession }));
vi.mock('#lib/actions/new-chat.js', () => ({ startNewChat, reportNewChatStartError: vi.fn() }));
vi.mock('#lib/actions/switch-space.js', () => ({
	activeSpaceId: () => settingsStore.settings.app.personaId,
	spaceSessions: (id: string) => sessions.filter((item) => item.persona_id === id),
	previewSpace,
	switchSpace
}));

import Sidebar from './Sidebar.svelte';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { shellStore } from '#lib/stores/shell.svelte.js';
import { unreadSessionOutputStore } from '#lib/stores/unread-session-output.svelte.js';

const footerLabels = ['Settings', 'Jobs', 'Skills', 'Gallery', 'Usage', 'Inbox'];
const custom = {
	id: 'nova',
	name: 'Nova',
	avatarToken: '✦',
	createdAt: 0
};

beforeEach(() => {
	vi.useFakeTimers();
	listRecentWorkspaces.mockResolvedValue([]);
	listWorkspaces.mockResolvedValue([]);
	vi.stubGlobal('electronAPI', {
		listRecentWorkspaces,
		filterExistingWorkspacePaths: async (paths: string[]) => paths
	});
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
	settingsStore.settings.app.personaId = 'orb';
	settingsStore.settings.app.personas = rosterWith([]);
	sessions.length = 0;
	shellStore.resetWorkspacePaths();
	for (const id of unreadSessionOutputStore.unreadSessionIds) unreadSessionOutputStore.remove(id);
});

describe('sidebar space picker', () => {
	it('lists every space above the footer divider, with the active avatar selected', () => {
		settingsStore.settings.app.personas = rosterWith([custom]);
		const { container, getByRole, getAllByRole } = render(Sidebar, { collapsed: false });
		const group = getByRole('radiogroup', { name: 'Spaces' });
		const orb = getByRole('radio', { name: 'Orb', checked: true });
		expect(orb.querySelector('svg.face')).toBeTruthy();
		expect(orb.querySelector('img')).toBeNull();
		expect(getAllByRole('radio')).toHaveLength(2);
		expect(getByRole('radio', { name: 'Nova', checked: false })).toBeTruthy();
		expect(container.querySelector('.notify-dot')).toBeNull();
		const footer = container.querySelector('.sidebar-footer');
		expect(footer).not.toBeNull();
		expect(group.nextElementSibling).toBe(footer);

		for (const label of footerLabels) {
			expect(getByRole('button', { name: label })).toBeTruthy();
			expect(footer?.contains(getByRole('button', { name: label }))).toBe(true);
		}
	});

	it('moves between listed spaces with the keyboard and switches on click', async () => {
		settingsStore.settings.app.personas = rosterWith([
			custom,
			{ ...custom, id: 'souma', name: 'Souma' }
		]);
		sessions.push(session('n1', 'Stargazing', 'nova'));
		const { getByRole, getByText } = render(Sidebar);
		const orb = getByRole('radio', { name: 'Orb', checked: true });
		orb.focus();
		await fireEvent.keyDown(orb, { key: 'ArrowRight' });
		const nova = getByRole('radio', { name: 'Nova' });
		expect(document.activeElement).toBe(nova);
		expect(switchSpace).not.toHaveBeenCalled();

		await fireEvent.click(getByRole('radio', { name: 'Nova' }));
		expect(switchSpace).toHaveBeenCalledWith('nova');
		expect(previewSpace).not.toHaveBeenCalled();
		expect(getByRole('radio', { name: 'Nova' }).textContent).toContain('✦');
		expect(getByText('Stargazing')).toBeTruthy();
	});

	it('shows a notify dot on a space avatar when that space has an unread session', () => {
		settingsStore.settings.app.personas = rosterWith([
			{ ...custom, id: 'souma', name: 'Souma' }
		]);
		sessions.push(session('s1', 'review', 'souma'));
		unreadSessionOutputStore.rememberSessions(sessions);
		unreadSessionOutputStore.markUnread('s1', 'souma');
		const { getByRole } = render(Sidebar);
		const souma = getByRole('radio', { name: 'Souma, unread' });
		expect(souma.querySelector('.notify-dot')).not.toBeNull();
		expect(getByRole('radio', { name: 'Orb' }).querySelector('.notify-dot')).toBeNull();
	});
});

function session(id: string, title: string, personaId: string): Session {
	return {
		id,
		workspace_id: 'repo',
		workspace_path: '/repo',
		title,
		model_id: 'model',
		provider_id: 'provider',
		status: 'active',
		origin: 'user',
		agent_mode: 'auto',
		pinned: false,
		running: false,
		persona_id: personaId,
		created_at: 0,
		updated_at: 0,
		token_usage: { input_tokens: 0, output_tokens: 0, cache_read: 0, cache_write: 0 }
	};
}

describe('sidebar sessions', () => {
	beforeEach(() => {
		vi.useRealTimers();
		HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
			this.open = true;
		};
		HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
			this.open = false;
		};
	});

	it('renders sessions and wires search, collapse and navigation', async () => {
		const morning = session('m1', 'morning', 'orb');
		sessions.push(morning, session('m2', 'evening', 'orb'));
		const { getByRole, getByText, getByTitle, queryByText } = render(Sidebar);

		await fireEvent.click(getByText('morning'));
		expect(navigateToSession).toHaveBeenCalledWith(morning);
		await fireEvent.click(getByRole('button', { name: 'New chat' }));
		expect(startNewChat).toHaveBeenLastCalledWith(undefined);
		await fireEvent.click(getByRole('button', { name: 'New chat in repo' }));
		expect(startNewChat).toHaveBeenLastCalledWith('/repo');

		await fireEvent.input(getByRole('searchbox'), { target: { value: 'morn' } });
		expect(queryByText('evening')).toBeNull();

		await fireEvent.input(getByRole('searchbox'), { target: { value: '' } });
		await fireEvent.click(getByTitle('/repo'));
		expect(getByTitle('/repo').getAttribute('aria-expanded')).toBe('false');
	});

	it('opens the context menu and rename dialog', async () => {
		sessions.push(session('m1', 'morning', 'orb'));
		const { getByRole, getByText } = render(Sidebar);
		await fireEvent.contextMenu(getByText('morning'));
		await fireEvent.click(getByRole('menuitem', { name: 'Rename' }));
		expect(getByRole('textbox', { name: 'Rename session' })).toHaveValue('morning');
	});

	it('removes an empty workspace through the confirmation dialog', async () => {
		shellStore.initializeDefaultWorkspace('/repo');
		listRecentWorkspaces.mockResolvedValue(['/empty']);
		const { container, findByRole, getByRole, queryByTitle } = render(Sidebar);

		await fireEvent.click(await findByRole('button', { name: 'Delete workspace empty' }));
		expect(deleteWorkspace).not.toHaveBeenCalled();
		expect(container.querySelector('aside')?.classList.contains('modal-open')).toBe(true);

		await fireEvent.click(getByRole('button', { name: 'Remove' }));
		expect(deleteWorkspace).toHaveBeenCalledWith('/empty');
		await waitFor(() => expect(queryByTitle('/empty')).toBeNull());
	});
});

describe('sidebar spaces', () => {
	it('keeps the session list below the search row', () => {
		sessions.push(session('m1', 'morning', 'orb'));
		const { getByRole } = render(Sidebar);
		const list = getByRole('region', { name: 'Sessions' });
		expect(list.parentElement?.classList.contains('session-track')).toBe(true);
		expect(list.classList.contains('session-list')).toBe(true);
	});

	it('shows only the current space list', () => {
		sessions.push(session('m1', 'morning', 'orb'), session('s1', 'review', 'souma'));
		const { getByText, queryByText } = render(Sidebar);
		expect(getByText('morning')).toBeTruthy();
		expect(queryByText('review')).toBeNull();
		expect(switchSpace).not.toHaveBeenCalled();
	});

	it('shows the next space shortcut on the neighbor avatar', async () => {
		settingsStore.settings.app.personas = rosterWith([
			{ ...custom, id: 'souma', name: 'Souma' }
		]);
		sessions.push(session('m1', 'morning', 'orb'), session('s1', 'review', 'souma'));
		const { getByRole } = render(Sidebar);
		const souma = getByRole('radio', { name: 'Souma' });
		await fireEvent.mouseEnter(souma.parentElement!);
		await vi.advanceTimersByTimeAsync(400);
		expect(document.body.textContent).toContain('Ctrl + Alt + ArrowRight');
	});
});
