// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
	globalThis.fetch = (async () =>
		new Response('{}', {
			status: 200,
			headers: { 'content-type': 'application/json' }
		})) as typeof fetch;
	globalThis.ResizeObserver ??= class {
		observe() {}
		unobserve() {}
		disconnect() {}
	} as unknown as typeof ResizeObserver;
});
vi.mock('$app/state', () => ({ page: { params: {}, url: new URL('http://localhost/') } }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('#lib/client/cometmind.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/client/cometmind.js')>();
	const { fakeServer } = await import('#lib/stores/chat/fake-turn-client.test-helper.js');
	return { ...actual, ...fakeServer.client };
});
vi.mock('#lib/sound/response-complete.js', () => ({
	playErrorSound: vi.fn(),
	playResponseCompleteSound: vi.fn()
}));

import ChatView from './ChatView.svelte';
import { chatStore, sessionTurns } from '#lib/stores/chat.svelte.js';
import {
	fakeServer as server,
	nextSessionId
} from '#lib/stores/chat/fake-turn-client.test-helper.js';
import { composerHistoryStore } from '#lib/stores/composer-history.svelte.js';
import { connectionState } from '#lib/stores/runtime.svelte.js';
import { sessionStore } from '#lib/stores/session.svelte.js';
import { shellStore } from '#lib/stores/shell.svelte.js';

Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let id: string;

beforeEach(async () => {
	vi.clearAllMocks();
	chatStore.clear();
	server.state.autoFinish = false;
	id = nextSessionId();
	sessionStore.setSessions([server.session(id)]);
	await connectionState.check();
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe('ChatView turns', () => {
	it('plays the first-turn flight for a deferred turn and shows it as busy', async () => {
		const play = vi.fn();
		const end = vi.fn();
		const attachView = sessionTurns.attachView;
		vi.spyOn(sessionTurns, 'attachView').mockImplementation((hooks) =>
			attachView({
				...hooks,
				playFirstTurn: (flight) => {
					play(flight.text);
					return hooks.playFirstTurn(flight);
				},
				endFirstTurn: () => {
					end();
					hooks.endFirstTurn();
				}
			})
		);
		sessionTurns.defer(id, { text: 'hello there' });
		const view = render(ChatView, { sessionId: id });

		await waitFor(() => expect(server.sentTexts(id)).toEqual(['hello there']));
		expect(play).toHaveBeenCalledWith('hello there');
		expect(shellStore.composerPhase).toBe('docked');
		await waitFor(() => expect(view.container.innerHTML).toContain('Add a follow-up'));

		server.run(id).finish('general reply');
		await waitFor(() => expect(view.container.innerHTML).not.toContain('Add a follow-up'));
		await waitFor(() => expect(end).toHaveBeenCalledOnce());
	});

	it('renders the reactive queue and removes a queued turn', async () => {
		server.transcripts.set(id, [{ type: 'user', text: 'earlier' }]);
		const run = server.startRun(id);
		sessionStore.setSessions([server.session(id)]);
		const view = render(ChatView, { sessionId: id });
		await waitFor(() => expect(chatStore.isStreamingFor(id)).toBe(true));

		await sessionTurns.submit(id, 'one');
		await sessionTurns.submit(id, 'two');
		await sessionTurns.submit(id, 'three');
		const banner = await view.findByText('3 messages queued');
		await fireEvent.click(banner);
		const [first, second] = server.serverQueue(id);
		await fireEvent.pointerDown(await view.findByLabelText('Remove queued message 1'));
		expect(server.client.deleteQueuedPrompt).toHaveBeenCalledWith(id, first);
		await view.findByText('2 messages queued');

		run.pop(second, 'two');
		await view.findByText('1 message queued');
		run.finish();
		await waitFor(() => expect(sessionTurns.isBusy(id)).toBe(false));
	});

	it('restores a rejected draft and detaches on unmount', async () => {
		server.transcripts.set(id, [{ type: 'user', text: 'earlier' }]);
		const run = server.startRun(id);
		sessionStore.setSessions([server.session(id)]);
		const attach = vi.spyOn(sessionTurns, 'attachView');
		const view = render(ChatView, { sessionId: id });
		await waitFor(() => expect(chatStore.isStreamingFor(id)).toBe(true));

		server.client.enqueueSessionPrompt.mockRejectedValueOnce(new Error('boom'));
		await sessionTurns.submit(id, 'try me again');
		await waitFor(() =>
			expect(view.container.querySelector('.composer')?.textContent).toContain('try me again')
		);

		const restore = vi.spyOn(attach.mock.calls[0][0], 'restoreDraft');
		view.unmount();
		server.client.enqueueSessionPrompt.mockRejectedValueOnce(new Error('boom'));
		await sessionTurns.submit(id, 'after unmount');
		expect(restore).not.toHaveBeenCalled();
		expect(composerHistoryStore.getPending(id)?.text).toBe('after unmount');
		run.finish();
	});
});
