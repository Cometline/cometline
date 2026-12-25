import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '#lib/types.js';

vi.mock('#lib/routes/session-route.js', () => ({ gotoSession: vi.fn() }));
vi.mock('#lib/stores/model.svelte.js', () => ({ modelStore: { selectFromSession: vi.fn() } }));
vi.mock('#lib/stores/session.svelte.js', () => ({
	sessionStore: { selectSession: vi.fn() }
}));
vi.mock('#lib/stores/session-visit-history.svelte.js', () => ({
	sessionVisitHistory: { recordVisit: vi.fn(), markActive: vi.fn() }
}));
vi.mock('#lib/stores/shell.svelte.js', () => ({
	shellStore: {
		workspacePath: '/',
		setActiveWorkspacePath: vi.fn(),
		setSidebarOrderWorkspacePath: vi.fn(),
		setSidebarOrderDiscordActive: vi.fn(),
		requestComposerFocus: vi.fn()
	}
}));

import { gotoSession } from '#lib/routes/session-route.js';
import { navigateToSession } from './navigate-to-session';

describe('navigateToSession', () => {
	beforeEach(() => vi.clearAllMocks());

	it('keeps a mini window on the mini session route', async () => {
		vi.stubGlobal('location', { pathname: '/mini/session/old' });
		await navigateToSession({ id: 'review', workspace_path: '' } as Session);
		expect(gotoSession).toHaveBeenCalledWith('review');
	});
});
