import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	goto: vi.fn().mockResolvedValue(undefined),
	detachActiveSession: vi.fn(),
	startDeferred: vi.fn(),
	sessionStore: { current: null as { id: string } | null },
	createNewSession: vi.fn(),
	requestComposerFocus: vi.fn()
}));

vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('#lib/stores/chat.svelte.js', () => ({
	chatStore: {
		sessionID: null,
		detachActiveSession: mocks.detachActiveSession
	},
	sessionTurns: { startDeferred: mocks.startDeferred }
}));
vi.mock('#lib/stores/session.svelte.js', () => ({
	sessionStore: mocks.sessionStore
}));
vi.mock('#lib/stores/shell.svelte.js', () => ({
	shellStore: { requestComposerFocus: mocks.requestComposerFocus }
}));
vi.mock('#lib/stores/app-toasts.svelte.js', () => ({
	appToastStore: { error: vi.fn() }
}));
vi.mock('#lib/actions/create-new-session.js', () => ({ createNewSession: mocks.createNewSession }));

import { appToastStore } from '#lib/stores/app-toasts.svelte.js';
import { reportNewChatStartError, startNewChat } from './new-chat';

describe('startNewChat', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.sessionStore.current = null;
		mocks.createNewSession.mockResolvedValue({ id: 'new-session' });
	});

	it('targets the new session composer after navigating', async () => {
		await startNewChat();

		expect(mocks.detachActiveSession).toHaveBeenCalledOnce();
		expect(mocks.requestComposerFocus).toHaveBeenCalledWith('new-session');
		expect(mocks.goto).toHaveBeenCalledWith('/session/new-session');
		expect(mocks.createNewSession.mock.invocationCallOrder[0]).toBeLessThan(
			mocks.detachActiveSession.mock.invocationCallOrder[0]
		);
	});

	it('starts the deferred turn of the session being left', async () => {
		mocks.sessionStore.current = { id: 'old-session' };
		await startNewChat();

		expect(mocks.startDeferred).toHaveBeenCalledWith('old-session');
		expect(mocks.startDeferred.mock.invocationCallOrder[0]).toBeLessThan(
			mocks.createNewSession.mock.invocationCallOrder[0]
		);
	});

	it('creates the session in the requested workspace', async () => {
		await startNewChat('/group/workspace');

		expect(mocks.createNewSession).toHaveBeenCalledWith('/group/workspace');
	});

	it('surfaces create-session failures via toast', () => {
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		reportNewChatStartError(new Error('invalid workspace'));

		expect(consoleError).toHaveBeenCalled();
		expect(appToastStore.error).toHaveBeenCalledWith(
			'Could not start new chat',
			'invalid workspace'
		);
		consoleError.mockRestore();
	});
});
