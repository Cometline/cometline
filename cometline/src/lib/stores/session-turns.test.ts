import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatTurnPayload, Session } from '#lib/types.js';
import {
	fakeServer as server,
	gate,
	nextSessionId,
	type FakeRun
} from './chat/fake-turn-client.test-helper';
import { chatStore, sessionTurns, type FirstTurnFlight, type TurnView } from './chat.svelte';
import { sessionStore } from './session.svelte';
import { shellStore } from './shell.svelte';

vi.mock('#lib/client/cometmind.js', async () => {
	const { fakeServer } = await import('./chat/fake-turn-client.test-helper');
	return fakeServer.client;
});
vi.mock('#lib/sound/response-complete.js', () => ({
	playErrorSound: vi.fn(),
	playResponseCompleteSound: vi.fn()
}));

const detach: (() => void)[] = [];
let id: string;

function attach(sessionId: string, play?: (flight: FirstTurnFlight) => void | Promise<void>) {
	const shown = { id: sessionId };
	const view = {
		getSessionId: () => shown.id,
		playFirstTurn: vi.fn<TurnView['playFirstTurn']>(
			play ?? ((flight) => void flight.stageUser(flight.text, flight.images))
		),
		endFirstTurn: vi.fn(),
		restoreDraft: vi.fn()
	};
	const off = sessionTurns.attachView(view);
	detach.push(off);
	return { ...view, shown, off };
}

function seed(sessionId: string) {
	chatStore.stageUserForSession(sessionId, 'prior');
	chatStore.revealStagedUserForSession(sessionId);
}

function holdActivation(sessionId: string) {
	const held = gate<Session>();
	server.client.getSession.mockImplementationOnce(() => held.promise);
	sessionTurns.activate(sessionId);
	return () => held.resolve(server.session(sessionId));
}

function queuedTexts(sessionId = id) {
	return sessionTurns.queued(sessionId).map((item) => item.text);
}

function userItems() {
	return chatStore.items.filter((item) => item.type === 'user');
}

async function activeRun(sessionId = id): Promise<FakeRun> {
	await vi.waitFor(() => server.run(sessionId));
	return server.run(sessionId);
}

beforeEach(() => {
	vi.clearAllMocks();
	chatStore.clear();
	sessionStore.setSessions([]);
	server.state.autoFinish = true;
	id = nextSessionId();
	chatStore.bindSession(id);
});

afterEach(() => {
	while (detach.length) detach.pop()!();
	vi.restoreAllMocks();
});

describe('sessionTurns submission', () => {
	it('sends an idle turn immediately without queueing it', async () => {
		server.state.autoFinish = false;
		const turn = sessionTurns.submit(id, 'hello');

		expect(server.sentTexts(id)).toEqual(['hello']);
		expect(queuedTexts()).toEqual([]);
		expect(sessionTurns.isBusy(id)).toBe(true);

		server.run(id).finish();
		await expect(turn).resolves.toBe(true);
		expect(sessionTurns.isBusy(id)).toBe(false);
		expect(userItems()).toEqual([expect.objectContaining({ text: 'hello', reveal: true })]);
	});

	it('passes the whole payload to the server', async () => {
		const payload: ChatTurnPayload = {
			text: 'agent prompt',
			displayText: '/job Fix login',
			images: [{ media_type: 'image/png', data: 'abc', id: '1' }],
			filePaths: ['README.md'],
			webContexts: [
				{ kind: 'page', title: 'Example', source: 'https://e.com', content: 'x' }
			],
			reasoningEffort: 'high',
			agentMode: 'cstack'
		};
		await sessionTurns.submit(id, payload);

		expect(server.sent.at(-1)?.request).toEqual({
			text: 'agent prompt',
			display_text: '/job Fix login',
			images: [{ media_type: 'image/png', data: 'abc' }],
			file_paths: ['README.md'],
			web_contexts: payload.webContexts,
			reasoning_effort: 'high',
			agent_mode: 'cstack'
		});
		expect(userItems()[0]).toMatchObject({ text: '/job Fix login', images: payload.images });
	});

	it('holds turns locally behind activation and runs them in order', async () => {
		const release = holdActivation(id);
		server.state.autoFinish = false;

		await expect(sessionTurns.submit(id, 'first')).resolves.toBe(true);
		await expect(
			sessionTurns.submit(id, { text: 'second', agentMode: 'cstack' })
		).resolves.toBe(true);
		expect(queuedTexts()).toEqual(['first', 'second']);
		expect(sessionTurns.queued(id)[1].agentMode).toBe('cstack');
		expect(sessionTurns.isBusy(id)).toBe(false);
		expect(server.sentTexts(id)).toEqual([]);

		release();
		const first = await activeRun();
		expect(queuedTexts()).toEqual(['second']);
		first.finish();
		(await activeRun()).finish();

		await vi.waitFor(() => expect(server.sentTexts(id)).toEqual(['first', 'second']));
		expect(server.sent.at(-1)?.request.agent_mode).toBe('cstack');
		expect(queuedTexts()).toEqual([]);
	});

	it('drops a duplicate queued turn but distinguishes agent modes', async () => {
		const release = holdActivation(id);

		await expect(sessionTurns.submit(id, 'same')).resolves.toBe(true);
		await expect(sessionTurns.submit(id, 'same')).resolves.toBe(false);
		await expect(sessionTurns.submit(id, { text: 'same', agentMode: 'cstack' })).resolves.toBe(
			true
		);
		expect(queuedTexts()).toEqual(['same', 'same']);

		release();
		await vi.waitFor(() => expect(server.sentTexts(id)).toEqual(['same', 'same']));
	});

	it('keeps a turn that matches the one being sent', async () => {
		const flightGate = gate();
		attach(id, async (flight) => {
			await flightGate.promise;
			flight.stageUser(flight.text);
		});
		const turn = sessionTurns.submit(id, 'same');

		await expect(sessionTurns.submit(id, 'same')).resolves.toBe(true);
		await expect(sessionTurns.submit(id, 'same')).resolves.toBe(false);
		flightGate.resolve();
		await turn;
		expect(server.sentTexts(id)).toEqual(['same', 'same']);
	});

	it('removes and clears local turns without calling the server', async () => {
		const release = holdActivation(id);
		void sessionTurns.submit(id, 'a');
		void sessionTurns.submit(id, 'b');
		void sessionTurns.submit(id, 'c');

		expect(sessionTurns.removeQueued(id, sessionTurns.queued(id)[0].id)).toBe(true);
		expect(sessionTurns.removeQueued(id, 'missing')).toBe(false);
		expect(queuedTexts()).toEqual(['b', 'c']);
		sessionTurns.clearQueue(id);
		expect(queuedTexts()).toEqual([]);
		expect(server.client.deleteQueuedPrompt).not.toHaveBeenCalled();

		void sessionTurns.submit(id, 'd');
		release();
		await vi.waitFor(() => expect(server.sentTexts(id)).toEqual(['d']));
	});

	it('clearing the queue does not interrupt the active turn', async () => {
		server.state.autoFinish = false;
		const turn = sessionTurns.submit(id, 'first');
		sessionTurns.clearQueue(id);
		expect(sessionTurns.isBusy(id)).toBe(true);
		server.run(id).finish();
		await turn;
	});

	it('keeps queues isolated per session', async () => {
		const other = nextSessionId();
		const release = holdActivation(id);
		void sessionTurns.submit(id, 'held');

		await sessionTurns.submit(other, 'free');
		expect(server.sentTexts(other)).toEqual(['free']);
		expect(queuedTexts()).toEqual(['held']);
		expect(queuedTexts(other)).toEqual([]);

		release();
		await vi.waitFor(() => expect(server.sentTexts(id)).toEqual(['held']));
	});

	it('hands held turns to the server when another stream attached first', async () => {
		const release = holdActivation(id);
		await expect(sessionTurns.submit(id, 'held')).resolves.toBe(true);
		await expect(sessionTurns.submit(id, 'next')).resolves.toBe(true);

		const foreign = server.startRun(id);
		const resumed = chatStore.resumeRun(id);
		release();
		await vi.waitFor(() => expect(server.serverQueue(id)).toHaveLength(2));
		await vi.waitFor(() =>
			expect(sessionTurns.queued(id).map((item) => item.id)).toEqual(server.serverQueue(id))
		);
		expect(queuedTexts()).toEqual(['held', 'next']);
		expect(server.sentTexts(id)).toEqual([]);
		expect(userItems()).toEqual([]);

		foreign.finish();
		await resumed;
	});

	it('restores the draft and keeps draining when a turn throws', async () => {
		sessionStore.setSessions([server.session(id)]);
		const view = attach(id);
		const release = holdActivation(id);
		void sessionTurns.submit(id, 'broken');
		void sessionTurns.submit(id, 'next');
		server.client.getSession.mockClear();
		vi.spyOn(shellStore, 'setSidebarOrderDiscordActive').mockImplementationOnce(() => {
			throw new Error('unexpected');
		});

		release();
		await vi.waitFor(() => expect(server.sentTexts(id)).toEqual(['next']));
		expect(view.restoreDraft).toHaveBeenCalledWith({ text: 'broken', images: undefined });
		await vi.waitFor(() => expect(server.client.getSession).toHaveBeenCalledOnce());
	});

	it('refreshes title metadata after a turn without blocking the next one', async () => {
		sessionStore.setSessions([{ ...server.session(id), title: 'Old' }]);
		const refresh = gate<Session>();
		server.client.getSession.mockImplementationOnce(() => refresh.promise);

		await sessionTurns.submit(id, 'hello');
		expect(server.client.getSession).toHaveBeenCalledWith(id);
		await sessionTurns.submit(id, 'again');
		expect(server.sentTexts(id)).toEqual(['hello', 'again']);

		refresh.resolve({ ...server.session(id), title: 'Renamed', running: true });
		await vi.waitFor(() => expect(sessionStore.sessions[0].title).toBe('Renamed'));
		expect(sessionStore.sessions[0].running).toBe(false);
	});

	it('cancels the active turn', async () => {
		server.state.autoFinish = false;
		const turn = sessionTurns.submit(id, 'hello');
		sessionTurns.cancel(id);
		await turn;
		expect(server.client.abortSession).toHaveBeenCalledWith(id);
		expect(sessionTurns.isBusy(id)).toBe(false);
	});
});

describe('sessionTurns activation', () => {
	it('sends a deferred turn on activation instead of loading the transcript', async () => {
		const other = nextSessionId();
		sessionTurns.defer(id, { text: 'from home' });
		sessionTurns.defer(other, { text: 'elsewhere' });

		sessionTurns.activate(id);
		expect(server.sentTexts(id)).toEqual(['from home']);
		expect(server.sentTexts(other)).toEqual([]);
		expect(server.client.getSessionMessages).not.toHaveBeenCalled();
		expect(sessionTurns.startDeferred(id)).toBe(false);

		expect(sessionTurns.startDeferred(other)).toBe(true);
		expect(server.sentTexts(other)).toEqual(['elsewhere']);
	});

	it('forgets a deferred turn when its session is removed', () => {
		sessionTurns.defer(id, { text: 'gone' });
		sessionStore.removeSession(id);
		expect(sessionTurns.startDeferred(id)).toBe(false);
	});

	it('loads an empty transcript and skips a cached one', async () => {
		sessionTurns.activate(id);
		await vi.waitFor(() => expect(server.client.getSessionMessages).toHaveBeenCalledWith(id));

		const cached = nextSessionId();
		seed(cached);
		chatStore.bindSession(cached);
		sessionTurns.activate(cached);
		await sessionTurns.submit(cached, 'after');
		await vi.waitFor(() => expect(server.sentTexts(cached)).toEqual(['after']));
		expect(server.client.getSessionMessages).not.toHaveBeenCalledWith(cached);
	});

	it('drops queue state when a session is removed', async () => {
		const release = holdActivation(id);
		await sessionTurns.submit(id, 'held');
		sessionStore.removeSession(id);
		expect(queuedTexts()).toEqual([]);

		release();
		await new Promise((resolve) => setTimeout(resolve));
		expect(server.sentTexts(id)).toEqual([]);
		expect(server.client.getSessionMessages).not.toHaveBeenCalled();
	});

	it.each([
		['left session first', ['left', 'next']],
		['next session first', ['next', 'left']]
	] as const)(
		'keeps the next session bound when switching during activation (%s)',
		async (_, order) => {
			const next = nextSessionId();
			server.transcripts.set(id, [{ type: 'user', text: 'left history' }]);
			seed(next);
			const releases = { left: holdActivation(id), next: () => {} };
			chatStore.bindSession(next);
			releases.next = holdActivation(next);

			for (const key of order) {
				releases[key]();
				await new Promise((resolve) => setTimeout(resolve));
				expect(chatStore.sessionID).toBe(next);
			}
			expect(userItems()).toEqual([expect.objectContaining({ text: 'prior' })]);

			chatStore.bindSession(id);
			expect(userItems()).toEqual([expect.objectContaining({ text: 'left history' })]);
		}
	);

	it('skips the transcript load for an in-flight turn', async () => {
		server.state.autoFinish = false;
		const turn = sessionTurns.submit(id, 'hello');
		sessionTurns.activate(id);
		await vi.waitFor(() => expect(server.client.getSession).toHaveBeenCalledWith(id));
		server.run(id).finish();
		await turn;
		expect(server.client.getSessionMessages).not.toHaveBeenCalled();
	});

	it('loads the transcript, resumes a discovered run, and holds turns behind it', async () => {
		const run = server.startRun(id);
		server.transcripts.set(id, [{ type: 'user', text: 'prior' }]);
		const release = holdActivation(id);
		await sessionTurns.submit(id, 'after resume');
		release();

		await vi.waitFor(() =>
			expect(server.client.streamSessionEvents).toHaveBeenCalledWith(
				id,
				expect.any(AbortSignal)
			)
		);
		expect(server.client.getSessionMessages.mock.invocationCallOrder[0]).toBeLessThan(
			server.client.streamSessionEvents.mock.invocationCallOrder[0]
		);
		expect(queuedTexts()).toEqual(['after resume']);
		expect(server.sentTexts(id)).toEqual([]);

		run.finish();
		await vi.waitFor(() => expect(server.sentTexts(id)).toEqual(['after resume']));
	});
});

describe('sessionTurns presentation', () => {
	it('starts the first send when the flight stages the user', async () => {
		const before = gate();
		const after = gate();
		const view = attach(id, async (flight) => {
			await before.promise;
			flight.stageUser(flight.text, flight.images);
			await after.promise;
		});
		const turn = sessionTurns.submit(id, { text: 'expanded', displayText: 'hello' });

		expect(view.playFirstTurn).toHaveBeenCalledWith(expect.objectContaining({ text: 'hello' }));
		expect(server.sentTexts(id)).toEqual([]);

		before.resolve();
		await vi.waitFor(() => expect(server.sentTexts(id)).toEqual(['expanded']));
		expect(userItems()).toEqual([expect.objectContaining({ text: 'hello', reveal: false })]);
		expect(view.endFirstTurn).not.toHaveBeenCalled();

		after.resolve();
		await turn;
		expect(userItems()).toEqual([expect.objectContaining({ text: 'hello', reveal: true })]);
		expect(view.endFirstTurn).toHaveBeenCalledOnce();
	});

	it('stages, reveals, and sends when the flight fails', async () => {
		attach(id, () => {
			throw new Error('flight interrupted');
		});
		await sessionTurns.submit(id, 'hello');
		expect(server.sentTexts(id)).toEqual(['hello']);
		expect(userItems()).toEqual([expect.objectContaining({ text: 'hello', reveal: true })]);
	});

	it('plays the flight for the viewed session before the chat store binds it', async () => {
		chatStore.bindSession(nextSessionId());
		const view = attach(id);
		await sessionTurns.submit(id, 'hello');
		expect(view.playFirstTurn).toHaveBeenCalledOnce();
		chatStore.bindSession(id);
		expect(userItems()).toEqual([expect.objectContaining({ text: 'hello', reveal: true })]);
	});

	it('keeps flight staging bound to its session when the view switches', async () => {
		const other = nextSessionId();
		const view = attach(id, async (flight) => {
			view.shown.id = other;
			chatStore.bindSession(other);
			flight.stageUser(flight.text);
		});
		await sessionTurns.submit(id, 'question A');

		expect(server.sentTexts(id)).toEqual(['question A']);
		expect(chatStore.items).toEqual([]);
		expect(view.endFirstTurn).not.toHaveBeenCalled();
		chatStore.bindSession(id);
		expect(userItems()).toEqual([expect.objectContaining({ reveal: true })]);
	});

	it('sends follow-ups before revealing them on the next tick', async () => {
		const view = attach(id);
		await sessionTurns.submit(id, 'first');
		const turn = sessionTurns.submit(id, 'second');

		expect(view.playFirstTurn).toHaveBeenCalledOnce();
		expect(server.sentTexts(id)).toEqual(['first', 'second']);
		expect(userItems().at(-1)).toMatchObject({ text: 'second', reveal: false });
		await turn;
		expect(userItems().at(-1)).toMatchObject({ text: 'second', reveal: true });
		expect(view.endFirstTurn).toHaveBeenCalledOnce();
	});

	it('treats a status-only fork transcript as a first turn', async () => {
		server.transcripts.set(id, [{ type: 'system', text: 'Forked from /old.' }]);
		await chatStore.loadTranscript(id);
		expect(chatStore.getCachedItemCount(id)).toBe(1);
		const view = attach(id);
		await sessionTurns.submit(id, 'hello');
		expect(view.playFirstTurn).toHaveBeenCalledOnce();
	});

	it('uses the view attached now, not the one that queued the turn', async () => {
		const stale = attach(id);
		const release = holdActivation(id);
		await sessionTurns.submit(id, 'hello');
		stale.off();
		const current = attach(id);

		release();
		await vi.waitFor(() => expect(current.endFirstTurn).toHaveBeenCalledOnce());
		expect(current.playFirstTurn).toHaveBeenCalledOnce();
		expect(stale.playFirstTurn).not.toHaveBeenCalled();
		expect(stale.endFirstTurn).not.toHaveBeenCalled();
	});

	it('reveals a background turn immediately without a flight', async () => {
		server.state.autoFinish = false;
		const view = attach(nextSessionId());
		const turn = sessionTurns.submit(id, 'background');
		expect(view.playFirstTurn).not.toHaveBeenCalled();
		expect(userItems()).toEqual([expect.objectContaining({ reveal: true })]);
		server.run(id).finish();
		await turn;
	});
});
