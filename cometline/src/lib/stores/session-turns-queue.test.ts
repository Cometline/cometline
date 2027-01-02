import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContextCompactionResult } from '#lib/generated/cometmind-api/index.js';
import type { ChatTurnPayload } from '#lib/types.js';
import {
	FakeApiError,
	fakeServer as server,
	gate,
	nextSessionId
} from './chat/fake-turn-client.test-helper';
import { appToastStore } from './app-toasts.svelte';
import { chatStore, sessionTurns } from './chat.svelte';
import { composerHistoryStore } from './composer-history.svelte';
import { sessionStore } from './session.svelte';

vi.mock('#lib/client/cometmind.js', async () => {
	const { fakeServer } = await import('./chat/fake-turn-client.test-helper');
	return fakeServer.client;
});
vi.mock('#lib/sound/response-complete.js', () => ({
	playErrorSound: vi.fn(),
	playResponseCompleteSound: vi.fn()
}));

const { client } = server;
const images = [{ media_type: 'image/png' as const, data: 'abc' }];
const full: ChatTurnPayload = {
	text: 'expanded prompt',
	displayText: '/skill original',
	images,
	filePaths: ['README.md'],
	webContexts: [{ kind: 'page', title: 'Reference', source: 'https://e.com', content: 'ctx' }],
	reasoningEffort: 'high',
	agentMode: 'cstack'
};
const fullRequest = {
	text: 'expanded prompt',
	display_text: '/skill original',
	images,
	file_paths: ['README.md'],
	web_contexts: full.webContexts,
	reasoning_effort: 'high',
	agent_mode: 'cstack'
};

let id: string;
let detach: () => void;
const restoreDraft = vi.fn();

function queuedTexts() {
	return sessionTurns.queued(id).map((item) => item.text);
}

function userTexts() {
	return chatStore.items.flatMap((item) => (item.type === 'user' ? [item.text] : []));
}

function startTurn(text = 'first') {
	server.state.autoFinish = false;
	const done = sessionTurns.submit(id, text);
	return { done, run: server.run(id) };
}

/** A run this window knows about only from the session list. */
function remoteRun() {
	const run = server.startRun(id);
	sessionStore.setSessions([server.session(id)]);
	return run;
}

beforeEach(() => {
	vi.clearAllMocks();
	chatStore.clear();
	sessionStore.setSessions([]);
	server.state.autoFinish = true;
	id = nextSessionId();
	chatStore.bindSession(id);
	detach = sessionTurns.attachView({
		getSessionId: () => id,
		playFirstTurn: (flight) => void flight.stageUser(flight.text, flight.images),
		endFirstTurn: () => {},
		restoreDraft
	});
});

afterEach(() => {
	detach();
	vi.restoreAllMocks();
});

describe('server admission', () => {
	it('admits a turn to the server while the session is busy', async () => {
		const { done, run } = startTurn();

		await expect(sessionTurns.submit(id, full)).resolves.toBe(true);
		expect(client.enqueueSessionPrompt).toHaveBeenCalledWith(id, fullRequest);
		expect(sessionTurns.queued(id)).toEqual([{ id: server.serverQueue(id)[0], ...full }]);
		expect(server.sentTexts(id)).toEqual(['first']);

		run.finish();
		await done;
		expect(server.sentTexts(id)).toEqual(['first']);
	});

	it('admits when only the session list says the session is running', async () => {
		remoteRun();
		expect(sessionTurns.isBusy(id)).toBe(true);
		await expect(sessionTurns.submit(id, 'steer')).resolves.toBe(true);
		expect(queuedTexts()).toEqual(['steer']);
	});

	it('drops a duplicate without restoring the draft', async () => {
		remoteRun();
		await sessionTurns.submit(id, 'same');
		await expect(sessionTurns.submit(id, 'same')).resolves.toBe(false);
		expect(queuedTexts()).toEqual(['same']);
		expect(restoreDraft).not.toHaveBeenCalled();
	});

	it('returns the draft when admission fails', async () => {
		remoteRun();
		client.enqueueSessionPrompt.mockRejectedValueOnce(new Error('boom'));
		await expect(sessionTurns.submit(id, full)).resolves.toBe(false);
		expect(restoreDraft).toHaveBeenCalledWith({ text: '/skill original', images });
		expect(queuedTexts()).toEqual([]);
	});

	it('stashes a rejected draft when no view shows the session', async () => {
		remoteRun();
		detach();
		const stash = vi.spyOn(composerHistoryStore, 'stashUnsent');
		client.enqueueSessionPrompt.mockRejectedValueOnce(new Error('boom'));
		await sessionTurns.submit(id, 'lost?');
		expect(stash).toHaveBeenCalledWith(id, { text: 'lost?', images: undefined });
		expect(restoreDraft).not.toHaveBeenCalled();
	});
});

describe('pop events', () => {
	it('moves a popped turn from the queue into the transcript', async () => {
		const { done, run } = startTurn();
		await sessionTurns.submit(id, full);
		run.emit({ type: 'text_delta', delta: 'working' });
		run.pop(sessionTurns.queued(id)[0].id, '/skill original');

		await vi.waitFor(() => expect(queuedTexts()).toEqual([]));
		expect(chatStore.items).toContainEqual(
			expect.objectContaining({
				type: 'user',
				text: '/skill original',
				images,
				contexts: [expect.objectContaining({ source: 'https://e.com' })]
			})
		);
		expect(client.deleteQueuedPrompt).not.toHaveBeenCalled();
		run.finish();
		await done;
	});

	it('removes a turn popped on the runtime stream', async () => {
		remoteRun();
		await sessionTurns.submit(id, 'steer');
		const popped = sessionTurns.queued(id)[0].id;
		sessionTurns.notePopped(id, popped);
		sessionTurns.notePopped(id, popped);
		expect(queuedTexts()).toEqual([]);
		expect(client.deleteQueuedPrompt).not.toHaveBeenCalled();
	});

	it('does not resurrect a turn popped before its admission returned', async () => {
		remoteRun();
		const response = gate<{ id?: string; status: string }>();
		client.enqueueSessionPrompt.mockImplementationOnce(() => response.promise);
		const submitted = sessionTurns.submit(id, 'fast');

		sessionTurns.notePopped(id, 'early');
		response.resolve({ id: 'early', status: 'queued' });
		await expect(submitted).resolves.toBe(true);
		expect(queuedTexts()).toEqual([]);
	});
});

describe('removal', () => {
	it('deletes an admitted turn on the server', async () => {
		remoteRun();
		await sessionTurns.submit(id, 'a');
		await sessionTurns.submit(id, 'b');
		const [a, b] = server.serverQueue(id);

		expect(sessionTurns.removeQueued(id, a)).toBe(true);
		expect(client.deleteQueuedPrompt).toHaveBeenCalledWith(id, a);
		expect(queuedTexts()).toEqual(['b']);
		expect(server.serverQueue(id)).toEqual([b]);
	});

	it('clears every admitted turn on the server and tolerates failures', async () => {
		remoteRun();
		await sessionTurns.submit(id, 'a');
		await sessionTurns.submit(id, 'b');
		client.deleteQueuedPrompt.mockRejectedValueOnce(new Error('offline'));

		sessionTurns.clearQueue(id);
		expect(client.deleteQueuedPrompt).toHaveBeenCalledTimes(2);
		expect(queuedTexts()).toEqual([]);
	});

	it('ignores removal of a turn that was already popped', async () => {
		remoteRun();
		await sessionTurns.submit(id, 'a');
		const [a] = server.serverQueue(id);
		sessionTurns.notePopped(id, a);
		expect(sessionTurns.removeQueued(id, a)).toBe(false);
		expect(client.deleteQueuedPrompt).not.toHaveBeenCalled();
	});
});

describe('idle and conflict races', () => {
	it('sends directly when the server went idle before admission', async () => {
		sessionStore.setSessions([{ ...server.session(id), running: true }]);
		await expect(sessionTurns.submit(id, 'late')).resolves.toBe(true);
		expect(client.enqueueSessionPrompt).toHaveBeenCalledOnce();
		expect(server.sentTexts(id)).toEqual(['late']);
		expect(restoreDraft).not.toHaveBeenCalled();
	});

	it('waits for the local stream to close when the server went idle first', async () => {
		const { done, run } = startTurn();
		server.state.autoFinish = true;
		client.enqueueSessionPrompt.mockRejectedValueOnce(new Error('session_idle'));

		await expect(sessionTurns.submit(id, 'late')).resolves.toBe(true);
		expect(queuedTexts()).toEqual(['late']);
		expect(server.sentTexts(id)).toEqual(['first']);

		run.finish();
		await done;
		expect(server.sentTexts(id)).toEqual(['first', 'late']);
	});

	it('shows a turn the server queued instead of starting, then follows that run', async () => {
		const run = server.startRun(id);
		server.transcripts.set(id, [{ type: 'user', text: 'existing' }]);
		const done = sessionTurns.submit(id, 'raced');

		await vi.waitFor(() => expect(queuedTexts()).toEqual(['raced']));
		await vi.waitFor(() => expect(client.streamSessionEvents).toHaveBeenCalled());
		expect(userTexts()).toEqual(['existing']);

		run.pop(sessionTurns.queued(id)[0].id, 'raced');
		run.finish();
		await done;
		expect(queuedTexts()).toEqual([]);
		expect(userTexts()).toEqual(['existing', 'raced']);
	});

	it('retries the whole turn after a session_running conflict', async () => {
		server.transcripts.set(id, [{ type: 'user', text: 'existing' }]);
		server.failNextSend(new FakeApiError(409, 'session_running'));
		client.streamSessionEvents.mockImplementationOnce(async function* () {
			yield { type: 'text_delta', delta: 'existing answer' };
			yield { type: 'done' };
		});

		await sessionTurns.submit(id, full);
		const requests = server.sent.filter((item) => item.sessionId === id);
		expect(requests.map((item) => item.request)).toEqual([fullRequest, fullRequest]);
		expect(userTexts()).toEqual(['existing', '/skill original']);
		expect(restoreDraft).not.toHaveBeenCalled();
	});

	it('returns the draft on another conflict while following the existing run', async () => {
		const run = server.startRun(id);
		server.failNextSend(new FakeApiError(409, 'session_busy'));
		const done = sessionTurns.submit(id, full);

		await vi.waitFor(() =>
			expect(restoreDraft).toHaveBeenCalledWith({ text: '/skill original', images })
		);
		expect(sessionTurns.isBusy(id)).toBe(true);
		run.finish();
		await done;
		expect(server.sentTexts(id)).toEqual(['expanded prompt']);
	});

	it('waits out a remote compaction and keeps one user bubble', async () => {
		server.patch(id, { running: true, compacting: true });
		client.getSession.mockImplementationOnce(async () => {
			server.patch(id, { running: false, compacting: false });
			return { ...server.session(id), running: true, compacting: true };
		});

		await sessionTurns.submit(id, 'patient');
		expect(server.sentTexts(id)).toEqual(['patient', 'patient']);
		expect(userTexts()).toEqual(['patient']);
	});

	it('falls back to a local send when compaction began before admission', async () => {
		sessionStore.setSessions([{ ...server.session(id), running: true }]);
		server.patch(id, { running: true, compacting: true });
		client.getSession.mockImplementationOnce(async () => {
			server.patch(id, { running: false, compacting: false });
			return server.session(id);
		});

		await expect(sessionTurns.submit(id, 'patient')).resolves.toBe(true);
		expect(server.sentTexts(id)).toEqual(['patient', 'patient']);
		expect(restoreDraft).not.toHaveBeenCalled();
	});
});

describe('compaction', () => {
	function holdCompaction() {
		const held = gate<ContextCompactionResult>();
		client.compactSessionContext.mockImplementationOnce(() => held.promise);
		sessionTurns.compact(id);
		return held;
	}

	beforeEach(() => {
		sessionStore.setSessions([server.session(id)]);
	});

	it('holds turns locally until compaction finishes', async () => {
		const success = vi.spyOn(appToastStore, 'success').mockImplementation(() => {});
		const held = holdCompaction();
		expect(sessionTurns.isBusy(id)).toBe(true);
		expect(sessionTurns.isCompacting(id)).toBe(true);
		expect(sessionTurns.ownsCompaction(id)).toBe(true);
		expect(sessionStore.sessions[0]).toMatchObject({ running: true, compacting: true });

		sessionTurns.compact(id);
		expect(client.compactSessionContext).toHaveBeenCalledOnce();
		await expect(sessionTurns.submit(id, 'after')).resolves.toBe(true);
		expect(queuedTexts()).toEqual(['after']);
		expect(client.enqueueSessionPrompt).not.toHaveBeenCalled();

		held.resolve({ status: 'compacted', estimated: 10, available: 90, context_window: 100 });
		await vi.waitFor(() => expect(server.sentTexts(id)).toEqual(['after']));
		expect(success).toHaveBeenCalledWith('Context compacted', expect.any(String));
		expect(chatStore.contextBudget).toMatchObject({ estimated: 10, compacted: true });
		expect(sessionTurns.isCompacting(id)).toBe(false);
	});

	it('refuses to compact a busy session', async () => {
		const { done, run } = startTurn();
		sessionTurns.compact(id);
		expect(client.compactSessionContext).not.toHaveBeenCalled();
		run.finish();
		await done;
	});

	it('reports a remote compaction without owning it', () => {
		sessionStore.setSessions([{ ...server.session(id), running: true, compacting: true }]);
		expect(sessionTurns.isCompacting(id)).toBe(true);
		expect(sessionTurns.ownsCompaction(id)).toBe(false);
	});

	it('stays quiet on conflict, reports other failures, and releases the session', async () => {
		const error = vi.spyOn(appToastStore, 'error').mockImplementation(() => {});
		holdCompaction().reject(new FakeApiError(409, 'session_running'));
		await vi.waitFor(() => expect(sessionTurns.isBusy(id)).toBe(false));
		expect(error).not.toHaveBeenCalled();

		await new Promise((resolve) => setTimeout(resolve));
		client.getSession.mockRejectedValueOnce(new Error('offline'));
		holdCompaction().reject(new Error('nope'));
		await vi.waitFor(() => expect(sessionTurns.isBusy(id)).toBe(false));
		expect(error).toHaveBeenCalledWith('Could not compact context', 'nope');
	});

	it('cancels a compaction for a session missing from the list', () => {
		sessionStore.setSessions([]);
		const held = holdCompaction();
		sessionTurns.cancel(id);
		expect(client.abortSession).toHaveBeenCalledWith(id);
		held.resolve({ status: 'skipped', reason: 'cancelled' });
	});
});

describe('held turns and other streams', () => {
	it('admits a turn when another run starts before the compaction poll notices', async () => {
		server.patch(id, { running: true, compacting: true });
		const polled = gate();
		client.getSession.mockImplementationOnce(async () => {
			await polled.promise;
			return server.session(id);
		});
		const done = sessionTurns.submit(id, 'patient');
		await vi.waitFor(() => expect(client.getSession).toHaveBeenCalledWith(id));

		server.patch(id, { compacting: false });
		const handoff = server.startRun(id);
		const resumed = chatStore.resumeRun(id);
		polled.resolve();
		await done;

		expect(queuedTexts()).toEqual(['patient']);
		expect(server.serverQueue(id)).toHaveLength(1);
		expect(userTexts()).toEqual([]);
		handoff.finish();
		await resumed;
	});

	it('waits for another stream to close when the server is already idle', async () => {
		const run = server.startRun(id);
		const resumed = chatStore.resumeRun(id);
		client.enqueueSessionPrompt
			.mockRejectedValueOnce(new Error('session_idle'))
			.mockRejectedValueOnce(new Error('session_idle'));

		const done = sessionTurns.submit(id, 'late');
		await vi.waitFor(() => expect(client.enqueueSessionPrompt).toHaveBeenCalledTimes(2));
		expect(server.sentTexts(id)).toEqual([]);

		run.finish();
		await resumed;
		await expect(done).resolves.toBe(true);
		expect(server.sentTexts(id)).toEqual(['late']);
		expect(userTexts()).toEqual(['late']);
	});

	/** Leaves a local turn held behind a server-admitted one with the loop idle. */
	async function holdBehindAdmitted() {
		const { done, run } = startTurn();
		await sessionTurns.submit(id, 'admitted');
		client.enqueueSessionPrompt.mockRejectedValueOnce(new Error('session_idle'));
		await sessionTurns.submit(id, 'local');
		server.state.autoFinish = true;
		run.finish();
		await done;
		expect(queuedTexts()).toEqual(['admitted', 'local']);
		return sessionTurns.queued(id)[0].id;
	}

	it('sends a local turn once the admitted turn ahead of it is popped', async () => {
		sessionTurns.notePopped(id, await holdBehindAdmitted());
		await vi.waitFor(() => expect(server.sentTexts(id)).toEqual(['first', 'local']));
		expect(queuedTexts()).toEqual([]);
	});

	it('sends a local turn once the admitted turn ahead of it is removed', async () => {
		sessionTurns.removeQueued(id, await holdBehindAdmitted());
		await vi.waitFor(() => expect(server.sentTexts(id)).toEqual(['first', 'local']));
		expect(queuedTexts()).toEqual([]);
	});

	it('admits the local turn when the pop arrives on another stream', async () => {
		const admitted = await holdBehindAdmitted();
		const run = server.startRun(id);
		const resumed = chatStore.resumeRun(id);
		run.pop(admitted, 'admitted');

		await vi.waitFor(() => expect(server.serverQueue(id)).toHaveLength(2));
		await vi.waitFor(() => expect(queuedTexts()).toEqual(['local']));
		expect(userTexts()).toContain('admitted');
		expect(userTexts()).not.toContain('local');
		run.finish();
		await resumed;
	});

	it('ignores an admission that returns after its session was removed', async () => {
		remoteRun();
		await sessionTurns.submit(id, 'kept');
		const response = gate<{ id?: string; status: string }>();
		client.enqueueSessionPrompt.mockImplementationOnce(() => response.promise);
		const submitted = sessionTurns.submit(id, 'late');

		sessionStore.removeSession(id);
		expect(queuedTexts()).toEqual([]);
		response.resolve({ id: 'srv-late', status: 'queued' });
		await expect(submitted).resolves.toBe(false);
		expect(queuedTexts()).toEqual([]);
	});
});
