// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '#lib/types.js';

vi.mock('$app/state', () => ({ page: { params: {}, url: { pathname: '/' } } }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path}` }));
vi.mock('$app/env', () => ({ browser: false }));

import Sidebar from './Sidebar.svelte';
import { sessionStore } from '#lib/stores/session.svelte.js';
import { PRODUCT_ICON_PATH } from '#lib/project-icon.js';

const footerLabels = ['Settings', 'Jobs', 'Skills', 'Gallery', 'Usage', 'Inbox'];

describe('TestSidebarAvatarSitsAboveTheFooterDivider', () => {
	afterEach(() => cleanup());

	it('centers the space avatar as the last item above the footer divider', () => {
		const { container, getByRole } = render(Sidebar, { collapsed: false });
		const avatar = getByRole('button', { name: 'Minako' }).querySelector('img');
		expect(avatar).not.toBeNull();
		const footer = container.querySelector('.sidebar-footer');
		expect(footer).not.toBeNull();
		expect(footer?.contains(avatar)).toBe(false);

		const avatarBox = avatar.compareDocumentPosition(footer as Node);
		expect(avatarBox & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

		const between = nodesBetween(avatar, footer as Element);
		expect(between.some((node) => node.getAttribute('role') === 'separator')).toBe(false);
		expect(avatar.getAttribute('data-space-avatar')).toBe('centered');
		expect(avatar.getAttribute('width')).toBe('16');

		for (const label of footerLabels) {
			expect(getByRole('button', { name: label })).toBeTruthy();
			expect(footer?.contains(getByRole('button', { name: label }))).toBe(true);
		}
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

describe('TestChoosingSidebarAvatarChangesSpaceOnly', () => {
	afterEach(() => {
		cleanup();
		sessionStore.setSessions([]);
	});

	it('choosing Souma shows Souma sessions and leaves Minako count and the product icon', async () => {
		sessionStore.setSessions([
			session('m1', 'morning', 'minako'),
			session('s1', 'review', 'souma')
		]);
		const { getByRole, queryByText } = render(Sidebar, { collapsed: false });
		expect(queryByText('morning')).toBeTruthy();
		expect(queryByText('review')).toBeNull();

		const spaces = getByRole('complementary', { name: 'Spaces' });
		await fireEvent.wheel(spaces, { deltaX: -180, deltaY: 0 });
		await new Promise((resolve) => setTimeout(resolve, 120));

		expect(getByRole('button', { name: 'Souma' }).querySelector('img')?.getAttribute('data-space-id')).toBe('souma');
		expect(queryByText('review')).toBeTruthy();
		expect(queryByText('morning')).toBeNull();
		expect(sessionStore.sessions.filter((item) => item.persona_id === 'minako')).toHaveLength(1);
		expect(PRODUCT_ICON_PATH).toBe('/app_icon.png');
	});
});

describe('TestSwipeMovesToTheNextSessionOnly', () => {
	afterEach(() => {
		cleanup();
		sessionStore.setSessions([]);
		sessionStore.selectSession(null);
	});

	it('a completed sidebar drag switches to Souma and leaves the session count', async () => {
		sessionStore.setSessions([session('m1', 'morning', 'minako'), session('r1', 'review', 'souma')]);
		const onOpenSession = vi.fn();
		const { getByRole, queryByText } = render(Sidebar, {
			collapsed: false,
			connectionName: 'local',
			onOpenSession
		});
		const spaces = getByRole('complementary', { name: 'Spaces' });
		await fireEvent.wheel(spaces, { deltaX: -180, deltaY: 0 });

		expect(onOpenSession).not.toHaveBeenCalled();
		expect(getByRole('button', { name: 'Souma' }).querySelector('img')?.getAttribute('data-space-id')).toBe('souma');
		expect(queryByText('review')).toBeTruthy();
		expect(sessionStore.sessions.filter((item) => item.persona_id === 'minako')).toHaveLength(1);
	});
});

describe('TestShortSwipeDoesNotChangeSession', () => {
	afterEach(() => {
		cleanup();
		sessionStore.setSessions([]);
		sessionStore.selectSession(null);
	});

	it('a drag shorter than the swipe threshold leaves Minako in front', async () => {
		sessionStore.setSessions([session('m1', 'morning', 'minako'), session('r1', 'review', 'souma')]);
		const onOpenSession = vi.fn();
		const { getByRole, queryByText } = render(Sidebar, { collapsed: false, onOpenSession });
		const spaces = getByRole('complementary', { name: 'Spaces' });
		await fireEvent.wheel(spaces, { deltaX: -20, deltaY: 0 });
		await new Promise((resolve) => setTimeout(resolve, 120));
		expect(getByRole('button', { name: 'Minako' })).toBeTruthy();
		expect(queryByText('morning')).toBeTruthy();

		expect(onOpenSession).not.toHaveBeenCalled();
		expect(queryByText('review')).toBeNull();
	});
});

function nodesBetween(start: Element, end: Element) {
	const found: Element[] = [];
	let cursor: Element | null = start.nextElementSibling;
	while (cursor && cursor !== end) {
		found.push(cursor);
		cursor = cursor.nextElementSibling;
	}
	return found;
}
