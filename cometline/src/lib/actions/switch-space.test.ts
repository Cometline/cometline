// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { goto } from '$app/navigation';
import { listAllSessions } from '#lib/client/cometmind.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { sessionStore } from '#lib/stores/session.svelte.js';
import { foreground } from '#lib/stores/foreground.svelte.js';
import { sessionVisitHistory } from '#lib/stores/session-visit-history.svelte.js';
import type { Session } from '#lib/types.js';
import {
	activeSpaceId,
	noteSpaceRun,
	previewSpace,
	setSpaceSessionRunning,
	resetSpaceLists,
	spaceSessions,
	switchSpace
} from './switch-space';
import { navigateToSession } from './navigate-to-session';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$app/env', () => ({ browser: false }));
vi.mock('#lib/client/cometmind.js', () => ({ listAllSessions: vi.fn() }));
vi.mock('./navigate-to-session', () => ({ navigateToSession: vi.fn() }));
vi.mock('#lib/stores/app-toasts.svelte.js', () => ({ appToastStore: { error: vi.fn() } }));

function session(id: string, persona_id: string, updated_at = 1) {
	return { id, persona_id, updated_at, workspace_path: '/repo' } as Session;
}

const morning = session('morning', 'orb');
const review = session('review', 'souma');
const list = vi.mocked(listAllSessions);

afterEach(() => {
	vi.resetAllMocks();
	foreground.id = 'orb';
	foreground.preview = null;
	foreground.switching = false;
	sessionStore.setSessions([]);
	resetSpaceLists();
	sessionVisitHistory.reset();
	localStorage.clear();
	settingsStore.apply({
		...settingsStore.settings,
		app: { ...settingsStore.settings.app, personaId: 'orb' }
	});
});

describe('TestSidebarSwipeRestoresRecentSession', () => {
	it('previews without navigating, then restores each space’s own last visit', async () => {
		sessionStore.setSessions([morning]);
		sessionVisitHistory.recordVisit('morning');
		list.mockResolvedValue({ sessions: [review, morning] });
		await previewSpace('souma');
		expect(activeSpaceId()).toBe('orb');
		expect(spaceSessions('souma')).toEqual([review]);
		expect(navigateToSession).not.toHaveBeenCalled();
		expect(await switchSpace('souma')).toBe(true);
		expect(navigateToSession).toHaveBeenCalledWith(review);
		list.mockResolvedValue({ sessions: [session('newer', 'orb', 3), morning] });
		expect(await switchSpace('orb')).toBe(true);
		expect(navigateToSession).toHaveBeenLastCalledWith(morning);
	});

	it('keeps every visited space title list', async () => {
		const custom = {
			id: 'nova',
			name: 'Nova',
			avatarPath: '',
			avatarToken: '',
			soulPath: '/nova.md',
			createdAt: 0
		};
		settingsStore.apply({
			...settingsStore.settings,
			app: {
				...settingsStore.settings.app,
				personas: { custom: [custom] }
			}
		});
		const later = session('later', 'nova');
		sessionStore.setSessions([morning]);
		list.mockResolvedValueOnce({ sessions: [review] });
		expect(await switchSpace('souma')).toBe(true);
		list.mockResolvedValueOnce({ sessions: [later] });
		expect(await switchSpace('nova')).toBe(true);
		expect(spaceSessions('orb').map((item) => item.id)).toEqual(['morning']);
		expect(spaceSessions('souma').map((item) => item.id)).toEqual(['review']);
	});

	it('loads an unvisited neighbor when its run starts', async () => {
		sessionStore.setSessions([morning]);
		const custom = {
			id: 'poteto',
			name: 'Poteto',
			avatarPath: '',
			avatarToken: '',
			soulPath: '/poteto.md',
			createdAt: 0
		};
		settingsStore.apply({
			...settingsStore.settings,
			app: {
				...settingsStore.settings.app,
				personas: { custom: [custom] }
			}
		});
		expect(settingsStore.settings.app.personas.custom.map((persona) => persona.id)).toContain(
			'poteto'
		);
		const running = session('review', 'poteto');
		running.running = true;
		list.mockImplementation(async (id) => ({
			sessions: id === 'poteto' ? [running] : []
		}));
		await noteSpaceRun('review', true);
		expect(spaceSessions('poteto').find((item) => item.id === 'review')?.running).toBe(true);
		expect(foreground.id).toBe('orb');
	});

	it('marks a cached neighbor session running without opening that space', async () => {
		sessionStore.setSessions([morning]);
		list.mockResolvedValueOnce({ sessions: [review] });
		expect(await switchSpace('souma')).toBe(true);
		list.mockResolvedValueOnce({ sessions: [morning] });
		expect(await switchSpace('orb')).toBe(true);
		expect(setSpaceSessionRunning('review', true)).toBe(true);
		expect(spaceSessions('souma').find((item) => item.id === 'review')?.running).toBe(true);
		expect(foreground.id).toBe('orb');
	});

	it('opens the new space session inside the mini window', async () => {
		sessionStore.setSessions([morning]);
		list.mockResolvedValue({ sessions: [review] });
		expect(await switchSpace('souma')).toBe(true);
		expect(navigateToSession).toHaveBeenCalledWith(review);
		expect(sessionStore.current?.id).not.toBe('morning');
	});

	it('navigates to the empty home without creating a session', async () => {
		list.mockResolvedValue({ sessions: [] });
		await switchSpace('souma');
		expect(goto).toHaveBeenCalledWith('/');
		expect(sessionStore.current).toBeNull();
		expect(navigateToSession).not.toHaveBeenCalled();
	});

	it('retains the route and selection if loading fails', async () => {
		sessionStore.appendSession(morning);
		list.mockRejectedValue(new Error('offline'));
		expect(await switchSpace('souma')).toBe(false);
		expect(sessionStore.current?.id).toBe('morning');
		expect(activeSpaceId()).toBe('orb');
		expect(goto).not.toHaveBeenCalled();
	});

	it('keeps the latest flick when an earlier switch is still running', async () => {
		let releaseSouma!: () => void;
		list.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					releaseSouma = () => resolve({ sessions: [review] });
				})
		);
		const souma = switchSpace('souma');
		await Promise.resolve();
		let releaseMinako!: () => void;
		list.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					releaseMinako = () => resolve({ sessions: [morning] });
				})
		);
		const minako = switchSpace('orb');
		await vi.waitFor(() => expect(releaseMinako).toEqual(expect.any(Function)));
		releaseSouma();
		await souma;
		releaseMinako();
		expect(await minako).toBe(true);
		expect(activeSpaceId()).toBe('orb');
		expect(navigateToSession).toHaveBeenCalledWith(morning);
		expect(navigateToSession).not.toHaveBeenCalledWith(review);
	});

	it('commits a ready preview without listing sessions again', async () => {
		sessionStore.setSessions([morning]);
		list.mockResolvedValue({ sessions: [review] });
		await previewSpace('souma');
		list.mockClear();
		expect(await switchSpace('souma')).toBe(true);
		expect(list).not.toHaveBeenCalled();
		expect(navigateToSession).toHaveBeenCalledWith(review);
	});

	it('does not allow a stale preview to replace the active list', async () => {
		let finish!: (result: { sessions: Session[] }) => void;
		list.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finish = resolve;
				})
		);
		const pending = previewSpace('souma');
		list.mockResolvedValue({ sessions: [review] });
		await switchSpace('souma', 'review');
		finish({ sessions: [] });
		await pending;
		expect(spaceSessions('souma')).toEqual([review]);
	});
});
