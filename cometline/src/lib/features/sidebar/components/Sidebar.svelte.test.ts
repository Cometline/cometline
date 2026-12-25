// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '#lib/types.js';

vi.mock('$app/state', () => ({ page: { params: {}, url: { pathname: '/' } } }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path}` }));
vi.mock('$app/env', () => ({ browser: false }));
const { previewSpace, switchSpace, sessions } = vi.hoisted(() => ({
	sessions: [] as Session[],
	previewSpace: vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined),
	switchSpace: vi.fn(async (id: string) => {
		settingsStore.settings.app.personaId = id;
		return true;
	})
}));
vi.mock('#lib/actions/switch-space.js', () => ({
	activeSpaceId: () => settingsStore.settings.app.personaId,
	spaceSessions: (id: string) => sessions.filter((item) => item.persona_id === id),
	previewSpace,
	switchSpace
}));

import Sidebar from './Sidebar.svelte';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { unreadSessionOutputStore } from '#lib/stores/unread-session-output.svelte.js';
import { PRODUCT_ICON_PATH } from '#lib/project-icon.js';

const footerLabels = ['Settings', 'Jobs', 'Skills', 'Gallery', 'Usage', 'Inbox'];
const custom = {
	id: 'nova',
	name: 'Nova',
	avatarPath: '',
	avatarToken: '✦',
	soulPath: '/nova',
	createdAt: 0
};

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.clearAllMocks();
	settingsStore.settings.app.personaId = 'minako';
	settingsStore.settings.app.personas.custom = [];
	sessions.length = 0;
	for (const id of unreadSessionOutputStore.unreadSessionIds) unreadSessionOutputStore.remove(id);
});

describe('sidebar space picker', () => {
	it('lists every space above the footer divider, with the active avatar selected', () => {
		settingsStore.settings.app.personas.custom = [custom];
		const { container, getByRole, getAllByRole } = render(Sidebar, { collapsed: false });
		const group = getByRole('radiogroup', { name: 'Spaces' });
		const minako = getByRole('radio', { name: 'Minako', checked: true });
		expect(minako.querySelector('img')?.getAttribute('src')).toContain('project_avatar_');
		expect(getAllByRole('radio')).toHaveLength(3);
		expect(getByRole('radio', { name: 'Souma', checked: false })).toBeTruthy();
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
		settingsStore.settings.app.personas.custom = [
			custom,
			{ ...custom, id: 'souma', name: 'Souma' }
		];
		sessions.push(session('n1', 'Stargazing', 'nova'));
		const { getByRole, getByText } = render(Sidebar);
		const minako = getByRole('radio', { name: 'Minako', checked: true });
		minako.focus();
		await fireEvent.keyDown(minako, { key: 'ArrowRight' });
		const souma = getByRole('radio', { name: 'Souma' });
		expect(document.activeElement).toBe(souma);
		expect(switchSpace).not.toHaveBeenCalled();

		await fireEvent.click(getByRole('radio', { name: 'Nova' }));
		expect(switchSpace).toHaveBeenCalledWith('nova');
		expect(previewSpace).not.toHaveBeenCalled();
		expect(getByRole('radio', { name: 'Nova' }).textContent).toContain('✦');
		expect(getByText('Stargazing')).toBeTruthy();
	});

	it('shows a notify dot on a space avatar when that space has an unread session', () => {
		sessions.push(session('s1', 'review', 'souma'));
		unreadSessionOutputStore.rememberSessions(sessions);
		unreadSessionOutputStore.markUnread('s1', 'souma');
		const { getByRole } = render(Sidebar);
		const souma = getByRole('radio', { name: 'Souma, unread' });
		expect(souma.querySelector('.notify-dot')).not.toBeNull();
		expect(getByRole('radio', { name: 'Minako' }).querySelector('.notify-dot')).toBeNull();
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

describe('sidebar space swipes', () => {
	it('pulls the next grouped page in from the right, then returns from the left', async () => {
		sessions.push(
			session('m1', 'morning', 'minako'),
			session('s1', 'review', 'souma'),
			{ ...session('s2', 'important', 'souma'), pinned: true },
			{
				...session('s3', 'gateway', 'souma'),
				gateway: { platform: 'discord', channel_id: '123', thread_id: '' }
			}
		);
		const onOpenSession = vi.fn();
		const { getByRole, getByText, queryByText } = render(Sidebar, { onOpenSession });
		const spaces = getByRole('complementary', { name: 'Spaces' });
		const search = getByRole('searchbox');
		const settings = getByRole('button', { name: 'Settings' });
		const current = getByRole('region', { name: 'Sessions' });
		Object.defineProperty(spaces, 'clientWidth', { value: 300 });
		expect(previewSpace).not.toHaveBeenCalled();
		expect(queryByText('review')).toBeNull();

		await fireEvent.wheel(current, { deltaX: 150 });
		expect(previewSpace).toHaveBeenCalledWith('souma');
		const preview = getByText('review').closest<HTMLElement>('[role="region"]')!;
		expect(preview.hasAttribute('inert')).toBe(true);
		expect(preview.textContent).toContain('Pinned');
		expect(preview.textContent).toContain('repo');
		expect(preview.textContent).toContain('Discord');
		expect(preview.style.left).toBe('100%');
		const track = current.parentElement!;
		expect(track.style.transform).toBe('translateX(-50%)');
		expect(track.contains(search)).toBe(false);
		expect(track.contains(settings)).toBe(false);
		expect(switchSpace).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(120);
		expect(track.style.transform).toBe('translateX(-100%)');
		expect(preview.style.left).toBe('100%');
		await vi.advanceTimersByTimeAsync(400);
		expect(switchSpace).toHaveBeenCalledWith('souma');
		expect(getByRole('region', { name: 'Sessions' })).toBe(preview);
		expect(preview.style.left).toBe('0%');
		expect(queryByText('morning')).toBeNull();
		expect(getByRole('radio', { name: 'Souma', checked: true })).toBeTruthy();

		await fireEvent.wheel(spaces, { deltaX: -150 });
		expect(getByText('morning').closest<HTMLElement>('[role="region"]')?.style.left).toBe(
			'-100%'
		);
		expect(track.style.transform).toBe('translateX(50%)');
		await vi.advanceTimersByTimeAsync(500);
		expect(switchSpace).toHaveBeenLastCalledWith('minako');
		expect(queryByText('review')).toBeNull();
		expect(onOpenSession).not.toHaveBeenCalled();
		expect(PRODUCT_ICON_PATH).toBe('/app_icon.png');
	});

	it('commits as soon as trackpad inertia starts after the swipe threshold', async () => {
		sessions.push(session('m1', 'morning', 'minako'), session('s1', 'review', 'souma'));
		const { getByRole } = render(Sidebar);
		const spaces = getByRole('complementary', { name: 'Spaces' });
		Object.defineProperty(spaces, 'clientWidth', { value: 300 });
		const current = getByRole('region', { name: 'Sessions' });
		const track = current.parentElement!;

		await fireEvent.wheel(spaces, { deltaX: 150 });
		expect(switchSpace).not.toHaveBeenCalled();
		expect(track.style.transform).toBe('translateX(-50%)');

		await fireEvent.wheel(spaces, { deltaX: 8 });
		expect(track.style.transform).toBe('translateX(-100%)');
		await vi.advanceTimersByTimeAsync(400);
		expect(switchSpace).toHaveBeenCalledWith('souma');
	});

	it('leftover momentum from one swipe cannot skip a second space', async () => {
		settingsStore.settings.app.personas.custom = [custom];
		sessions.push(
			session('m1', 'morning', 'minako'),
			session('s1', 'review', 'souma'),
			session('n1', 'stargazing', 'nova')
		);
		const { getByRole, queryByText } = render(Sidebar);
		const spaces = getByRole('complementary', { name: 'Spaces' });
		Object.defineProperty(spaces, 'clientWidth', { value: 300 });

		await fireEvent.wheel(spaces, { deltaX: 150 });
		await fireEvent.wheel(spaces, { deltaX: 8 });
		for (let step = 0; step < 30; step++) {
			await vi.advanceTimersByTimeAsync(16);
			await fireEvent.wheel(spaces, { deltaX: Math.max(1, 7 - step * 0.2) });
		}
		expect(switchSpace).toHaveBeenCalledTimes(1);
		expect(switchSpace).toHaveBeenCalledWith('souma');
		expect(switchSpace).not.toHaveBeenCalledWith('nova');
		expect(getByRole('radio', { name: 'Souma', checked: true })).toBeTruthy();
		expect(queryByText('stargazing')).toBeNull();

		await vi.advanceTimersByTimeAsync(120);
		await fireEvent.wheel(spaces, { deltaX: 150 });
		await vi.advanceTimersByTimeAsync(500);
		expect(switchSpace).toHaveBeenLastCalledWith('nova');
	});

	it('lets a second swipe start while leftover inertia is still arriving', async () => {
		settingsStore.settings.app.personas.custom = [custom];
		sessions.push(
			session('m1', 'morning', 'minako'),
			session('s1', 'review', 'souma'),
			session('n1', 'stargazing', 'nova')
		);
		const { getByRole } = render(Sidebar);
		const spaces = getByRole('complementary', { name: 'Spaces' });
		Object.defineProperty(spaces, 'clientWidth', { value: 300 });

		await fireEvent.wheel(spaces, { deltaX: 150 });
		await fireEvent.wheel(spaces, { deltaX: 8 });
		for (let step = 0; step < 20; step++) {
			await vi.advanceTimersByTimeAsync(16);
			await fireEvent.wheel(spaces, { deltaX: Math.max(1, 7 - step * 0.2) });
		}
		expect(switchSpace).toHaveBeenCalledTimes(1);
		expect(switchSpace).toHaveBeenCalledWith('souma');

		await fireEvent.wheel(spaces, { deltaX: 24 });
		await fireEvent.wheel(spaces, { deltaX: 48 });
		await fireEvent.wheel(spaces, { deltaX: 90 });
		await fireEvent.wheel(spaces, { deltaX: 8 });
		await vi.advanceTimersByTimeAsync(500);
		expect(switchSpace).toHaveBeenLastCalledWith('nova');
	});

	it('follows a second swipe while the first switch is still settling', async () => {
		settingsStore.settings.app.personas.custom = [custom];
		sessions.push(
			session('m1', 'morning', 'minako'),
			session('s1', 'review', 'souma'),
			session('n1', 'stargazing', 'nova')
		);
		let releaseSwitch!: () => void;
		switchSpace.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					releaseSwitch = () => resolve(true);
				})
		);
		const { getByRole } = render(Sidebar);
		const spaces = getByRole('complementary', { name: 'Spaces' });
		Object.defineProperty(spaces, 'clientWidth', { value: 300 });
		const track = () => getByRole('region', { name: 'Sessions' }).parentElement as HTMLElement;

		await fireEvent.wheel(spaces, { deltaX: 150 });
		await fireEvent.wheel(spaces, { deltaX: 8 });
		const first = track().style.transform;
		await fireEvent.wheel(spaces, { deltaX: 40 });
		await fireEvent.wheel(spaces, { deltaX: 70 });
		const second = track().style.transform;
		expect({ first, second, moved: first !== second }).toEqual({
			first: 'translateX(-100%)',
			second: 'translateX(-36.66666666666667%)',
			moved: true
		});
		releaseSwitch();
		await vi.advanceTimersByTimeAsync(0);
	});

	it('lets a new swipe start after a switch without waiting for a click', async () => {
		settingsStore.settings.app.personas.custom = [custom];
		sessions.push(
			session('m1', 'morning', 'minako'),
			session('s1', 'review', 'souma'),
			session('n1', 'stargazing', 'nova')
		);
		const { getByRole } = render(Sidebar);
		const spaces = getByRole('complementary', { name: 'Spaces' });
		Object.defineProperty(spaces, 'clientWidth', { value: 300 });

		await fireEvent.wheel(spaces, { deltaX: 150 });
		await fireEvent.wheel(spaces, { deltaX: 8 });
		await vi.advanceTimersByTimeAsync(400);
		expect(switchSpace).toHaveBeenCalledWith('souma');

		await fireEvent.wheel(spaces, { deltaX: 24 });
		await fireEvent.wheel(spaces, { deltaX: 48 });
		await fireEvent.wheel(spaces, { deltaX: 90 });
		await fireEvent.wheel(spaces, { deltaX: 8 });
		await vi.advanceTimersByTimeAsync(500);
		expect(switchSpace).toHaveBeenLastCalledWith('nova');
	});

	it('ignores reverse bounce wheels after a switch', async () => {
		sessions.push(session('m1', 'morning', 'minako'), session('s1', 'review', 'souma'));
		const { getByRole } = render(Sidebar);
		const spaces = getByRole('complementary', { name: 'Spaces' });
		Object.defineProperty(spaces, 'clientWidth', { value: 300 });
		const current = getByRole('region', { name: 'Sessions' });
		const track = current.parentElement!;

		await fireEvent.wheel(spaces, { deltaX: 150 });
		await fireEvent.wheel(spaces, { deltaX: 8 });
		expect(switchSpace).toHaveBeenCalledWith('souma');

		await fireEvent.wheel(spaces, { deltaX: -28 });
		await fireEvent.wheel(spaces, { deltaX: -54 });
		await fireEvent.wheel(spaces, { deltaX: -80 });
		expect(switchSpace).toHaveBeenCalledTimes(1);
		expect(switchSpace).not.toHaveBeenCalledWith('minako');
		expect(track.style.transform).not.toBe('translateX(50%)');
		expect(track.style.transform).not.toBe('translateX(100%)');
	});

	it('a drag shorter than the swipe threshold leaves Minako in front', async () => {
		sessions.push(session('m1', 'morning', 'minako'), session('r1', 'review', 'souma'));
		const onOpenSession = vi.fn();
		const { getByRole, queryByText } = render(Sidebar, { collapsed: false, onOpenSession });
		const spaces = getByRole('complementary', { name: 'Spaces' });
		await fireEvent.wheel(spaces, { deltaX: 20 });
		await vi.advanceTimersByTimeAsync(500);
		expect(switchSpace).not.toHaveBeenCalled();
		expect(getByRole('radio', { name: 'Minako', checked: true })).toBeTruthy();
		expect(queryByText('morning')).toBeTruthy();

		expect(onOpenSession).not.toHaveBeenCalled();
		expect(queryByText('review')).toBeNull();
	});
});
