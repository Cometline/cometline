import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StreamEvent } from '#lib/types.js';
import { getReasoningSegments } from '#lib/features/chat/reasoning.js';
import {
	buildAssistantTimeline,
	buildThinkingAttribution,
	shouldGroupAssistantTimeline
} from '#lib/features/chat/thinking-attribution.js';

const { goto } = vi.hoisted(() => ({ goto: vi.fn() }));
const { createNewSession } = vi.hoisted(() => ({ createNewSession: vi.fn() }));
const { playErrorSound, playResponseCompleteSound } = vi.hoisted(() => ({
	playErrorSound: vi.fn(),
	playResponseCompleteSound: vi.fn()
}));

vi.mock('$app/env', () => ({ browser: true }));
vi.mock('$app/navigation', () => ({ goto }));

vi.mock('#lib/client/cometmind.js', () => ({
	getSessionMessages: vi.fn(),
	isSessionNotFoundError: vi.fn((err) => err?.code === 'session_not_found'),
	listChildSessions: vi.fn(),
	streamMessage: vi.fn(),
	streamSessionEvents: vi.fn(),
	abortSession: vi.fn(),
	QueuedTurnError: class QueuedTurnError extends Error {
		readonly id?: string;
		readonly status: string;

		constructor(id: string | undefined, status: string) {
			super('queued');
			this.name = 'QueuedTurnError';
			this.id = id;
			this.status = status;
		}
	}
}));
vi.mock('#lib/actions/create-new-session.js', () => ({ createNewSession }));
vi.mock('#lib/sound/response-complete.js', () => ({ playErrorSound, playResponseCompleteSound }));

import {
	abortSession,
	getSessionMessages,
	listChildSessions,
	streamMessage,
	streamSessionEvents
} from '#lib/client/cometmind.js';
import { chatStore, revealRemoteUserItems, sessionTurns } from './chat.svelte';
import { sessionStore } from './session.svelte';
import { unreadSessionOutputStore } from './unread-session-output.svelte';
import { startNewChat } from '#lib/actions/new-chat.js';
import { deliverWindowSyncFromPeer } from '#lib/window-sync.js';

async function flushAnimationFrames() {
	await new Promise<void>((resolve) => {
		if (typeof requestAnimationFrame === 'function') {
			requestAnimationFrame(() => resolve());
		} else {
			resolve();
		}
	});
}

async function waitForStore(predicate: () => boolean) {
	await vi.waitFor(async () => {
		await flushAnimationFrames();
		expect(predicate()).toBe(true);
	});
}

async function* eventsOf(...events: StreamEvent[]) {
	for (const event of events) {
		yield event;
	}
}

function mockTranscript(sessionId: string, text: string) {
	return {
		session_id: sessionId,
		items: [{ type: 'user' as const, text }]
	};
}

function hasReasoningText(text: string) {
	return chatStore.items.some(
		(item) =>
			item.type === 'assistant' &&
			getReasoningSegments(item.reasoning).some((segment) => segment.text.includes(text))
	);
}

describe('chatStore session switching', () => {
	beforeEach(() => {
		chatStore.clear();
		sessionStore.setSessions([]);
		goto.mockClear();
		vi.clearAllMocks();
		createNewSession.mockResolvedValue({ id: 'new-session' });
		vi.mocked(listChildSessions).mockResolvedValue({ sessions: [] });
		vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
			cb(0);
			return 0;
		});
	});

	it('discards missing sessions without requesting children', async () => {
		sessionStore.setSessions([
			{
				id: 'missing-session',
				workspace_id: 'workspace-1',
				workspace_path: '/tmp/workspace',
				title: 'Missing',
				model_id: 'model',
				provider_id: 'provider',
				status: 'active',
				origin: 'user',
				token_usage: { input_tokens: 0, output_tokens: 0, cache_read: 0, cache_write: 0 },
				pinned: false,
				agent_mode: 'auto',
				running: false,
				created_at: 0,
				updated_at: 0
			}
		]);
		vi.mocked(getSessionMessages).mockRejectedValue({ code: 'session_not_found' });

		chatStore.bindSession('missing-session');
		await chatStore.loadTranscript('missing-session');

		expect(listChildSessions).not.toHaveBeenCalled();
		expect(sessionStore.sessions).toEqual([]);
		expect(chatStore.sessionID).toBe(null);
		expect(goto).toHaveBeenCalledWith('/');
	});

	it('loads session B transcript when switching from session A with partial stream', async () => {
		vi.mocked(streamMessage).mockImplementation(async function* (sessionId) {
			if (sessionId === 'sess-a') {
				yield { type: 'text_delta', delta: 'partial A' };
				await new Promise<void>(() => {});
			}
		});

		vi.mocked(getSessionMessages).mockImplementation(async (sessionId) =>
			mockTranscript(sessionId, `history ${sessionId}`)
		);

		chatStore.bindSession('sess-a');
		void chatStore.send('sess-a', 'question A');
		await vi.waitFor(() =>
			expect(chatStore.items.some((item) => item.type === 'assistant')).toBe(true)
		);

		chatStore.bindSession('sess-b');
		await chatStore.loadTranscript('sess-b');

		expect(chatStore.sessionID).toBe('sess-b');
		expect(chatStore.items).toEqual([
			expect.objectContaining({ type: 'user', text: 'history sess-b' })
		]);
		expect(chatStore.isStreamingFor('sess-b')).toBe(false);
	});

	it('restores session A cache when switching back during stream', async () => {
		let releaseA: (() => void) | undefined;
		const aGate = new Promise<void>((resolve) => {
			releaseA = resolve;
		});

		vi.mocked(streamMessage).mockImplementation(async function* (sessionId) {
			if (sessionId === 'sess-a') {
				yield { type: 'text_delta', delta: 'live A' };
				await aGate;
				yield { type: 'done' };
			}
		});

		vi.mocked(getSessionMessages).mockResolvedValue(mockTranscript('sess-b', 'history B'));

		chatStore.bindSession('sess-a');
		void chatStore.send('sess-a', 'question A');
		await vi.waitFor(() =>
			expect(chatStore.items.some((item) => item.type === 'assistant')).toBe(true)
		);

		const assistantBeforeLeave = chatStore.items.find((item) => item.type === 'assistant');

		chatStore.bindSession('sess-b');
		await chatStore.loadTranscript('sess-b');
		expect(
			chatStore.items.some((item) => item.type === 'user' && item.text === 'history B')
		).toBe(true);

		chatStore.bindSession('sess-a');
		const assistantOnReturn = chatStore.items.find((item) => item.type === 'assistant');
		expect(assistantOnReturn?.id).toBe(assistantBeforeLeave?.id);
		expect(assistantOnReturn?.type === 'assistant' ? assistantOnReturn.text : '').toContain(
			'live A'
		);

		releaseA!();
		await vi.waitFor(() => expect(chatStore.isStreamingFor('sess-a')).toBe(false));
	});

	it('marks background stream output unread until its session is opened', async () => {
		let releaseA: (() => void) | undefined;
		const aGate = new Promise<void>((resolve) => {
			releaseA = resolve;
		});

		vi.mocked(streamMessage).mockImplementation(async function* (sessionId) {
			if (sessionId === 'sess-a') {
				await aGate;
				yield { type: 'text_delta', delta: 'background answer' };
				yield { type: 'done' };
			}
		});

		chatStore.bindSession('sess-a');
		const sendA = chatStore.send('sess-a', 'question A');
		await vi.waitFor(() => expect(chatStore.isStreamingFor('sess-a')).toBe(true));

		chatStore.bindSession('sess-b');
		releaseA!();
		await sendA;

		expect(unreadSessionOutputStore.isUnread('sess-a')).toBe(true);

		chatStore.bindSession('sess-a');
		expect(unreadSessionOutputStore.isUnread('sess-a')).toBe(false);
	});

	it('allows concurrent sends in different sessions', async () => {
		vi.mocked(streamMessage).mockImplementation(async function* (sessionId) {
			if (sessionId === 'sess-a') {
				yield* eventsOf({ type: 'text_delta', delta: 'answer A' }, { type: 'done' });
				return;
			}
			if (sessionId === 'sess-b') {
				yield* eventsOf({ type: 'text_delta', delta: 'answer B' }, { type: 'done' });
			}
		});

		chatStore.bindSession('sess-a');
		const sendA = chatStore.send('sess-a', 'question A');
		await vi.waitFor(() => expect(chatStore.isStreamingFor('sess-a')).toBe(true));

		chatStore.bindSession('sess-b');
		const sendB = chatStore.send('sess-b', 'question B');
		await vi.waitFor(() => expect(chatStore.isStreamingFor('sess-b')).toBe(true));

		await Promise.all([sendA, sendB]);

		expect(chatStore.isStreamingFor('sess-a')).toBe(false);
		expect(chatStore.isStreamingFor('sess-b')).toBe(false);

		chatStore.bindSession('sess-a');
		expect(
			chatStore.items.some(
				(item) => item.type === 'assistant' && item.text.includes('answer A')
			)
		).toBe(true);

		chatStore.bindSession('sess-b');
		expect(
			chatStore.items.some(
				(item) => item.type === 'assistant' && item.text.includes('answer B')
			)
		).toBe(true);
	});

	it('detaches active session without aborting background stream', async () => {
		let releaseA: (() => void) | undefined;
		const aGate = new Promise<void>((resolve) => {
			releaseA = resolve;
		});

		vi.mocked(streamMessage).mockImplementation(async function* (sessionId) {
			if (sessionId === 'sess-a') {
				yield { type: 'text_delta', delta: 'background A' };
				await aGate;
				yield { type: 'done' };
			}
		});

		chatStore.bindSession('sess-a');
		const sendA = chatStore.send('sess-a', 'question A');
		await vi.waitFor(() => expect(chatStore.isStreamingFor('sess-a')).toBe(true));

		chatStore.detachActiveSession();

		expect(chatStore.sessionID).toBe(null);
		expect(chatStore.isStreamingFor('sess-a')).toBe(true);

		releaseA!();
		await sendA;

		chatStore.bindSession('sess-a');
		expect(
			chatStore.items.some(
				(item) => item.type === 'assistant' && item.text.includes('background A')
			)
		).toBe(true);
	});

	it('starts pending first turn in background when new chat is opened before activation', async () => {
		sessionStore.appendSession({
			id: 'sess-a',
			workspace_id: 'workspace-1',
			workspace_path: '/tmp/workspace',
			title: 'Pending',
			model_id: 'model',
			provider_id: 'provider',
			status: 'active',
			origin: 'user',
			token_usage: { input_tokens: 0, output_tokens: 0, cache_read: 0, cache_write: 0 },
			pinned: false,
			agent_mode: 'auto',
			running: false,
			created_at: 0,
			updated_at: 0
		});
		sessionTurns.defer('sess-a', {
			text: 'question A',
			displayText: 'shown A',
			reasoningEffort: 'high'
		});
		vi.mocked(streamMessage).mockImplementation(async function* (sessionId) {
			if (sessionId === 'sess-a') {
				yield { type: 'text_delta', delta: 'answer A' };
				yield { type: 'done' };
			}
		});

		startNewChat();

		await vi.waitFor(() =>
			expect(streamMessage).toHaveBeenCalledWith(
				'sess-a',
				expect.objectContaining({
					text: 'question A',
					display_text: 'shown A',
					reasoning_effort: 'high'
				}),
				expect.any(AbortSignal)
			)
		);
		await vi.waitFor(() => expect(chatStore.isStreamingFor('sess-a')).toBe(false));
		expect(sessionTurns.startDeferred('sess-a')).toBe(false);

		chatStore.bindSession('sess-a');
		expect(chatStore.items).toEqual([
			expect.objectContaining({ type: 'user', text: 'shown A' }),
			expect.objectContaining({ type: 'assistant', text: 'answer A' })
		]);
	});

	it('detaches the active chat while creating a new persisted session', async () => {
		let resolveSession: ((session: { id: string }) => void) | undefined;
		createNewSession.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveSession = resolve;
				})
		);
		chatStore.bindSession('sess-a');

		const newChat = startNewChat();

		expect(chatStore.sessionID).toBe('sess-a');
		resolveSession?.({ id: 'sess-b' });
		await newChat;
		expect(chatStore.sessionID).toBe(null);
	});

	it('surfaces an error item when the model fails before any output (e.g. 401)', async () => {
		vi.mocked(streamMessage).mockImplementation(async function* () {
			yield { type: 'error', message: 'cometsdk: openai: authentication failed (HTTP 401)' };
		});

		chatStore.bindSession('sess-a');
		await chatStore.send('sess-a', 'hi');

		await vi.waitFor(() => expect(chatStore.isStreamingFor('sess-a')).toBe(false));

		const errorItem = chatStore.items.find((item) => item.type === 'error');
		expect(errorItem).toBeDefined();
		if (errorItem?.type !== 'error') return;
		expect(errorItem.text).toContain('API key is invalid or missing');
		expect(chatStore.hasRunError('sess-a')).toBe(true);
		expect(playErrorSound).toHaveBeenCalledTimes(1);
		expect(playResponseCompleteSound).not.toHaveBeenCalled();
		const assistantHost = chatStore.items.find(
			(item) => item.type === 'assistant' && !item.text.trim()
		);
		expect(assistantHost).toBeDefined();
	});

	it('surfaces an error item when streamMessage throws before any output', async () => {
		vi.mocked(streamMessage).mockImplementation(async function* () {
			throw new Error('cometsdk: openai: authentication failed (HTTP 401)');
			yield { type: 'done' };
		});

		chatStore.bindSession('sess-a');
		await chatStore.send('sess-a', 'hi');

		await vi.waitFor(() => expect(chatStore.isStreamingFor('sess-a')).toBe(false));

		const errorItem = chatStore.items.find((item) => item.type === 'error');
		expect(errorItem).toBeDefined();
		if (errorItem?.type !== 'error') return;
		expect(errorItem.text).toContain('API key is invalid or missing');
		expect(chatStore.hasRunError('sess-a')).toBe(true);
		expect(playErrorSound).toHaveBeenCalledTimes(1);
		expect(playResponseCompleteSound).not.toHaveBeenCalled();
	});

	it('plays the run sound when the user cancels without marking the session failed', async () => {
		vi.mocked(streamMessage).mockImplementation(async function* (_sessionId, _payload, signal) {
			if (!signal) throw new Error('Expected an abort signal');
			yield { type: 'text_delta', delta: 'working' };
			await new Promise<void>((_resolve, reject) => {
				if (signal.aborted) {
					reject(new DOMException('Aborted', 'AbortError'));
					return;
				}
				signal.addEventListener(
					'abort',
					() => reject(new DOMException('Aborted', 'AbortError')),
					{ once: true }
				);
			});
		});

		chatStore.bindSession('sess-a');
		const send = chatStore.send('sess-a', 'hi');
		await vi.waitFor(() => expect(chatStore.isStreamingFor('sess-a')).toBe(true));

		await chatStore.cancel('sess-a');
		await send;

		expect(abortSession).toHaveBeenCalledWith('sess-a');
		expect(chatStore.hasRunError('sess-a')).toBe(false);
		expect(playResponseCompleteSound).toHaveBeenCalledTimes(1);
		expect(playErrorSound).not.toHaveBeenCalled();
	});

	it('aborts a discovered running session before its local stream attaches', async () => {
		sessionStore.setSessions([
			{
				id: 'sess-a',
				workspace_id: 'workspace-1',
				workspace_path: '/tmp/workspace',
				title: 'Running elsewhere',
				model_id: 'model',
				provider_id: 'provider',
				status: 'active',
				origin: 'user',
				token_usage: { input_tokens: 0, output_tokens: 0, cache_read: 0, cache_write: 0 },
				pinned: false,
				agent_mode: 'auto',
				running: true,
				created_at: 0,
				updated_at: 0
			}
		]);

		await chatStore.cancel('sess-a');

		expect(abortSession).toHaveBeenCalledWith('sess-a');
	});

	it('clears the failed marker after a successful retry', async () => {
		vi.mocked(streamMessage)
			.mockImplementationOnce(async function* () {
				yield { type: 'error', message: 'provider failed' };
				yield { type: 'done' };
			})
			.mockImplementationOnce(async function* () {
				yield { type: 'text_delta', delta: 'recovered' };
				yield { type: 'done' };
			});

		chatStore.bindSession('sess-a');
		await chatStore.send('sess-a', 'first');
		expect(chatStore.hasRunError('sess-a')).toBe(true);

		await chatStore.send('sess-a', 'retry');

		expect(chatStore.hasRunError('sess-a')).toBe(false);
		expect(playErrorSound).toHaveBeenCalledTimes(1);
		expect(playResponseCompleteSound).toHaveBeenCalledTimes(1);
	});

	it('stageUserForSession writes to target session when active session differs', () => {
		chatStore.bindSession('sess-a');
		chatStore.stageUserForSession('sess-b', 'message for B');
		chatStore.bindSession('sess-b');
		expect(
			chatStore.items.some((item) => item.type === 'user' && item.text === 'message for B')
		).toBe(true);
		chatStore.bindSession('sess-a');
		expect(
			chatStore.items.some((item) => item.type === 'user' && item.text === 'message for B')
		).toBe(false);
	});

	it('blocks duplicate send in the same session', async () => {
		let releaseA: (() => void) | undefined;
		const aGate = new Promise<void>((resolve) => {
			releaseA = resolve;
		});

		vi.mocked(streamMessage).mockImplementation(async function* () {
			yield { type: 'text_delta', delta: 'working' };
			await aGate;
			yield { type: 'done' };
		});

		chatStore.bindSession('sess-a');
		void chatStore.send('sess-a', 'first');
		await vi.waitFor(() => expect(chatStore.isStreamingFor('sess-a')).toBe(true));

		await expect(chatStore.send('sess-a', 'second')).rejects.toThrow(
			'Session is already streaming'
		);
		expect(vi.mocked(streamMessage)).toHaveBeenCalledTimes(1);

		releaseA!();
	});

	it('applies streamed text immediately without waiting for animation frames', async () => {
		vi.stubGlobal('requestAnimationFrame', () => 1);
		let release: (() => void) | undefined;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		vi.mocked(streamMessage).mockImplementation(async function* () {
			yield { type: 'text_delta', delta: 'hello ' };
			await gate;
			yield { type: 'done' };
		});

		chatStore.bindSession('sess-a');
		void chatStore.send('sess-a', 'prompt');
		await vi.waitFor(() => {
			expect(
				chatStore.items.some(
					(item) => item.type === 'assistant' && item.text.includes('hello')
				)
			).toBe(true);
		});

		release!();
	});

	it('does not replace a local live stream with a peer window snapshot', async () => {
		let release: (() => void) | undefined;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		vi.mocked(streamMessage).mockImplementation(async function* () {
			yield { type: 'text_delta', delta: 'hello ' };
			await gate;
			yield { type: 'text_delta', delta: 'world' };
			yield { type: 'done' };
		});

		chatStore.bindSession('sess-a');
		void chatStore.send('sess-a', 'prompt');
		await waitForStore(() =>
			chatStore.items.some((item) => item.type === 'assistant' && item.text.includes('hello'))
		);

		const live = chatStore.items.find((item) => item.type === 'assistant');
		expect(live?.id).toBeTruthy();

		deliverWindowSyncFromPeer({
			type: 'chat-items',
			sessionId: 'sess-a',
			items: [
				{ id: 'history-0', type: 'user', text: 'prompt' },
				{
					id: 'history-assistant-1',
					type: 'assistant',
					text: 'hel',
					pending: true
				}
			]
		});

		const after = chatStore.items.find((item) => item.type === 'assistant');
		expect(after?.id).toBe(live?.id);
		expect(after?.text).toContain('hello');

		release!();
	});

	it('applies peer window snapshots when this window is not streaming', () => {
		chatStore.bindSession('sess-a');
		deliverWindowSyncFromPeer({
			type: 'chat-items',
			sessionId: 'sess-a',
			items: [{ id: 'peer-user', type: 'user', text: 'from peer', reveal: false }]
		});

		expect(chatStore.items).toEqual([
			expect.objectContaining({
				id: 'peer-user',
				type: 'user',
				text: 'from peer',
				reveal: true
			})
		]);
	});

	it('replays and follows an already-running session', async () => {
		vi.mocked(getSessionMessages).mockResolvedValue(
			mockTranscript('sess-a', 'remote question')
		);
		vi.mocked(streamSessionEvents).mockImplementation(async function* () {
			yield { type: 'text_delta', delta: 'replayed answer' };
			yield { type: 'done' };
		});

		chatStore.bindSession('sess-a');
		await chatStore.loadTranscript('sess-a');
		await chatStore.resumeRun('sess-a');

		expect(streamSessionEvents).toHaveBeenCalledWith('sess-a', expect.any(AbortSignal));
		expect(chatStore.items).toEqual([
			expect.objectContaining({ type: 'user', text: 'remote question' }),
			expect.objectContaining({ type: 'assistant', text: 'replayed answer', pending: false })
		]);
		expect(chatStore.isStreamingFor('sess-a')).toBe(false);
	});

	it('continues the current assistant after a persisted step on resume', async () => {
		vi.mocked(getSessionMessages).mockResolvedValue({
			session_id: 'sess-a',
			items: [
				{ type: 'user', text: 'remote question' },
				{ type: 'assistant', text: 'persisted answer' },
				{ type: 'tool', tool_name: 'read', tool_input: {}, tool_output: 'done' }
			]
		});
		vi.mocked(streamSessionEvents).mockImplementation(async function* () {
			yield { type: 'text_delta', delta: ' continued' };
			yield { type: 'done' };
		});

		chatStore.bindSession('sess-a');
		await chatStore.loadTranscript('sess-a');
		await chatStore.resumeRun('sess-a');

		const assistants = chatStore.items.filter((item) => item.type === 'assistant');
		expect(assistants).toHaveLength(1);
		expect(assistants[0]).toMatchObject({
			text: 'persisted answer continued',
			pending: false
		});
		expect(
			chatStore.items.some((item) => item.type === 'tool' && item.toolName === 'read')
		).toBe(true);
	});

	it('continues the sent bubble when a handoff is still part of the same turn', async () => {
		vi.mocked(getSessionMessages).mockResolvedValue({
			session_id: 'sess-a',
			items: [
				{ type: 'user', text: 'ask' },
				{
					type: 'tool',
					tool_name: 'handoff_space',
					tool_input: { to_persona_id: 'poteto' },
					tool_output: '{"session_id":"chat","status":"pending"}'
				},
				{ type: 'assistant', text: 'sent' }
			]
		});
		vi.mocked(streamSessionEvents).mockImplementation(async function* () {
			yield { type: 'text_delta', delta: ' waiting' };
			yield { type: 'done' };
		});

		chatStore.bindSession('sess-a');
		await chatStore.loadTranscript('sess-a');
		await chatStore.resumeRun('sess-a');

		const assistants = chatStore.items.filter((item) => item.type === 'assistant');
		expect(assistants).toHaveLength(1);
		expect(assistants[0]).toMatchObject({ text: 'sent waiting' });
	});

	it('fills the reply bubble when a handoff follow-up resumes', async () => {
		vi.mocked(getSessionMessages).mockResolvedValue({
			session_id: 'sess-a',
			items: [
				{ type: 'user', text: 'ask' },
				{
					type: 'tool',
					tool_name: 'handoff_space',
					tool_input: { to_persona_id: 'poteto' },
					tool_output: '{"session_id":"chat","status":"pending"}'
				},
				{ type: 'assistant', text: 'sent' },
				{
					type: 'system',
					text: 'cometmind:handoff-reply:v1 {"handoff_id":"h1","persona_id":"poteto","session_id":"chat","status":"completed"}'
				}
			]
		});
		vi.mocked(streamSessionEvents).mockImplementation(async function* () {
			yield { type: 'text_delta', delta: 'pong' };
			yield { type: 'done' };
		});

		chatStore.bindSession('sess-a');
		await chatStore.loadTranscript('sess-a');
		const before = chatStore.items.filter((item) => item.type === 'assistant');
		expect(before.map((item) => (item.type === 'assistant' ? item.text : ''))).toEqual([
			'sent',
			''
		]);
		await chatStore.resumeRun('sess-a');

		const assistants = chatStore.items.filter((item) => item.type === 'assistant');
		expect(assistants).toHaveLength(2);
		expect(assistants[0]).toMatchObject({ text: 'sent' });
		expect(assistants[1]).toMatchObject({
			text: 'pong',
			handoff: {
				id: 'received:h1',
				personaId: 'poteto',
				sessionId: 'chat',
				status: 'completed'
			}
		});
	});

	it('switches a conflicting send to the current run stream', async () => {
		const onConflict = vi.fn();
		let releaseResume: (() => void) | undefined;
		const resumeGate = new Promise<void>((resolve) => {
			releaseResume = resolve;
		});
		vi.mocked(streamMessage).mockImplementation(async function* () {
			throw { status: 409 };
			yield { type: 'done' };
		});
		vi.mocked(getSessionMessages).mockResolvedValue(
			mockTranscript('sess-a', 'existing question')
		);
		vi.mocked(streamSessionEvents).mockImplementation(async function* () {
			await resumeGate;
			yield { type: 'text_delta', delta: 'existing answer' };
			yield { type: 'done' };
		});

		chatStore.bindSession('sess-a');
		const send = chatStore.send('sess-a', 'conflicting question', { onConflict });

		await vi.waitFor(() => expect(onConflict).toHaveBeenCalledOnce());
		expect(chatStore.isStreamingFor('sess-a')).toBe(true);
		releaseResume!();
		await send;

		expect(streamSessionEvents).toHaveBeenCalledWith('sess-a', expect.any(AbortSignal));
		expect(chatStore.items).toEqual([
			expect.objectContaining({ type: 'user', text: 'existing question' }),
			expect.objectContaining({ type: 'assistant', text: 'existing answer' })
		]);
	});

	it('returns explicit session-running conflicts for queue retry without restoring a draft', async () => {
		const onConflict = vi.fn();
		vi.mocked(streamMessage).mockImplementation(async function* () {
			throw { status: 409, code: 'session_running' };
			yield { type: 'done' };
		});
		vi.mocked(getSessionMessages).mockResolvedValue(
			mockTranscript('sess-a', 'existing question')
		);
		vi.mocked(streamSessionEvents).mockImplementation(async function* () {
			yield { type: 'text_delta', delta: 'existing answer' };
			yield { type: 'done' };
		});

		chatStore.bindSession('sess-a');
		const outcome = await chatStore.send('sess-a', 'queued question', { onConflict });

		expect(outcome).toBe('session_running');
		expect(onConflict).not.toHaveBeenCalled();
		expect(chatStore.isStreamingFor('sess-a')).toBe(false);
	});

	it('does not clobber in-flight cache when loadTranscript returns user-only server data', async () => {
		let releaseA: (() => void) | undefined;
		const aGate = new Promise<void>((resolve) => {
			releaseA = resolve;
		});

		vi.mocked(streamMessage).mockImplementation(async function* (sessionId) {
			if (sessionId === 'sess-a') {
				yield { type: 'reasoning_start' };
				yield { type: 'reasoning_delta', text: 'thinking about jokes' };
				await aGate;
				yield { type: 'done' };
			}
		});

		vi.mocked(getSessionMessages).mockImplementation(async (sessionId) =>
			mockTranscript(sessionId, `server-only ${sessionId}`)
		);

		chatStore.bindSession('sess-a');
		void chatStore.send('sess-a', 'write a joke');
		await waitForStore(() => hasReasoningText('thinking about jokes'));

		chatStore.bindSession('sess-b');
		await chatStore.loadTranscript('sess-b');

		chatStore.bindSession('sess-a');
		await chatStore.loadTranscript('sess-a');

		expect(hasReasoningText('thinking about jokes')).toBe(true);

		releaseA!();
		await vi.waitFor(() => expect(chatStore.isStreamingFor('sess-a')).toBe(false));
	});

	it('preserves partial reasoning when switching back during stream', async () => {
		let releaseA: (() => void) | undefined;
		const aGate = new Promise<void>((resolve) => {
			releaseA = resolve;
		});

		vi.mocked(streamMessage).mockImplementation(async function* (sessionId) {
			if (sessionId === 'sess-a') {
				yield { type: 'reasoning_start' };
				yield { type: 'reasoning_delta', text: 'live reasoning' };
				await aGate;
				yield { type: 'done' };
			}
			if (sessionId === 'sess-b') {
				yield { type: 'text_delta', delta: 'answer B' };
				yield { type: 'done' };
			}
		});

		vi.mocked(getSessionMessages).mockImplementation(async (sessionId) =>
			mockTranscript(sessionId, `history ${sessionId}`)
		);

		chatStore.bindSession('sess-a');
		void chatStore.send('sess-a', 'question A');
		await waitForStore(() => hasReasoningText('live reasoning'));

		chatStore.bindSession('sess-b');
		void chatStore.send('sess-b', 'question B');
		await vi.waitFor(() => expect(chatStore.isStreamingFor('sess-b')).toBe(true));

		chatStore.bindSession('sess-a');
		expect(hasReasoningText('live reasoning')).toBe(true);

		releaseA!();
		await vi.waitFor(() => expect(chatStore.isStreamingFor('sess-a')).toBe(false));
	});

	it('coalesces historical assistant steps across tool rows on transcript reload', async () => {
		vi.mocked(getSessionMessages).mockResolvedValue({
			session_id: 'sess-a',
			items: [
				{ type: 'user', text: 'inspect main.go' },
				{ type: 'reasoning', text: 'Need to inspect files.' },
				{
					type: 'tool',
					tool_name: 'read_file',
					tool_input: { path: 'main.go' },
					tool_output: 'package main'
				},
				{ type: 'assistant', text: 'The file contains Go code.' }
			]
		});

		chatStore.bindSession('sess-a');
		await chatStore.loadTranscript('sess-a');

		expect(chatStore.items).toHaveLength(3);
		expect(chatStore.items[0]).toMatchObject({ type: 'user', text: 'inspect main.go' });
		expect(chatStore.items[1]).toMatchObject({
			type: 'assistant',
			text: 'The file contains Go code.',
			reasoning: {
				segments: [{ text: 'Need to inspect files.', pending: false }]
			}
		});
		expect(chatStore.items[2]).toMatchObject({
			type: 'tool',
			toolName: 'read_file',
			output: 'package main',
			afterSegment: 0
		});
	});

	it('groups reasoning-less memory and tools under the assistant on reload', async () => {
		vi.mocked(getSessionMessages).mockResolvedValue({
			session_id: 'sess-a',
			items: [
				{ type: 'user', text: 'run ls and pwd for me' },
				{
					type: 'memory',
					memories: [
						{
							id: 'm1',
							content: 'prefers zsh',
							kind: 'semantic',
							bucket: 'semantic',
							similarity: 0.9,
							effective_weight: 1
						}
					]
				},
				{
					type: 'tool',
					tool_name: 'list_dir',
					tool_input: { path: '.' },
					tool_output: 'a\nb'
				},
				{
					type: 'tool',
					tool_name: 'run_command',
					tool_input: { command: 'pwd' },
					tool_output: '/tmp'
				},
				{ type: 'assistant', text: 'Here are the results.' }
			]
		});

		chatStore.bindSession('sess-a');
		await chatStore.loadTranscript('sess-a');

		const assistant = chatStore.items.find((item) => item.type === 'assistant');
		expect(assistant).toBeTruthy();
		const assistantIndex = chatStore.items.findIndex((item) => item === assistant);
		const memoryIndex = chatStore.items.findIndex((item) => item.type === 'memory');
		const firstToolIndex = chatStore.items.findIndex((item) => item.type === 'tool');

		expect(assistantIndex).toBeGreaterThanOrEqual(0);
		expect(memoryIndex).toBeGreaterThan(assistantIndex);
		expect(firstToolIndex).toBeGreaterThan(assistantIndex);

		const attribution = buildThinkingAttribution(chatStore.items);
		const timeline = buildAssistantTimeline(assistant!.id, chatStore.items, attribution);
		expect(timeline.map((entry) => entry.kind)).toEqual(['memory', 'tool', 'tool']);
		expect(shouldGroupAssistantTimeline(assistant as never, timeline)).toBe(true);
		expect(attribution.toolIdsInBuffer.size).toBe(2);
		expect(attribution.memoryIdsInBuffer.size).toBe(1);

		// The auto-created assistant placeholder must not collide with the id of
		// the row that triggered it, or the keyed transcript throws
		// `each_key_duplicate`.
		const ids = chatStore.items.map((item) => item.id);
		expect(new Set(ids).size).toBe(ids.length);
	});
});

describe('revealRemoteUserItems', () => {
	it('does not copy a source window flight-hidden user row', () => {
		const items = revealRemoteUserItems([
			{ id: 'u1', type: 'user', text: 'in flight', reveal: false },
			{ id: 'a1', type: 'assistant', text: '', pending: true }
		]);

		expect(items[0]).toMatchObject({ id: 'u1', reveal: true });
		expect(items[1]).toMatchObject({ id: 'a1', pending: true });
	});
});

describe('chatStore clear and subagents', () => {
	beforeEach(() => {
		chatStore.clear();
		sessionStore.setSessions([]);
		vi.clearAllMocks();
		vi.mocked(listChildSessions).mockResolvedValue({ sessions: [] });
		vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
			cb(0);
			return 0;
		});
	});

	it('loadTranscript after clear does not show subagent items', async () => {
		vi.mocked(getSessionMessages).mockResolvedValue({
			session_id: 'sess-a',
			items: []
		});
		vi.mocked(listChildSessions).mockResolvedValue({ sessions: [] });

		chatStore.bindSession('sess-a');
		await chatStore.loadTranscript('sess-a');

		expect(chatStore.items).toEqual([]);
		expect(chatStore.items.some((item) => item.type === 'subagent')).toBe(false);
	});

	it('ignores orphan child sessions when transcript has no delegate tool', async () => {
		vi.mocked(getSessionMessages).mockResolvedValue({
			session_id: 'sess-a',
			items: []
		});
		vi.mocked(listChildSessions).mockResolvedValue({
			sessions: [
				{
					id: 'child-1',
					workspace_id: 'workspace-1',
					workspace_path: '/tmp/workspace',
					title: 'Delegated task',
					model_id: 'model',
					provider_id: 'provider',
					status: 'active',
					origin: 'user',
					token_usage: {
						input_tokens: 0,
						output_tokens: 0,
						cache_read: 0,
						cache_write: 0
					},
					pinned: false,
					agent_mode: 'auto',
					running: false,
					parent_session_id: 'sess-a',
					purpose: 'refactor auth',
					delegation_status: 'completed',
					output_summary: 'done',
					created_at: 0,
					updated_at: 0
				}
			]
		});

		chatStore.bindSession('sess-a');
		await chatStore.loadTranscript('sess-a');

		expect(chatStore.items).toEqual([]);
		expect(chatStore.items.some((item) => item.type === 'subagent')).toBe(false);
	});
});

describe('chatStore transcript pagination', () => {
	beforeEach(() => {
		chatStore.clear();
		sessionStore.setSessions([]);
		vi.clearAllMocks();
		vi.mocked(listChildSessions).mockResolvedValue({ sessions: [] });
	});

	it('loads a recent page and prepends older items without remounting live ids', async () => {
		vi.mocked(getSessionMessages).mockImplementation(async (_id, opts) => {
			if (opts?.before) {
				return {
					session_id: 'sess-page',
					items: [
						{ type: 'user' as const, text: 'older-user' },
						{ type: 'assistant' as const, text: 'older-assistant' }
					],
					has_more: false
				};
			}
			return {
				session_id: 'sess-page',
				items: [
					{ type: 'user' as const, text: 'recent-user' },
					{ type: 'assistant' as const, text: 'recent-assistant' }
				],
				has_more: true,
				next_before: '1000:msg-recent'
			};
		});

		await chatStore.loadTranscript('sess-page');
		expect(chatStore.hasMoreHistory).toBe(true);
		const recentIds = chatStore.items.map((item) => item.id);
		expect(recentIds[0]).toBe('history-0');

		const prepended = await chatStore.loadOlderTranscript('sess-page');
		expect(prepended).toBeGreaterThan(0);
		const texts = chatStore.items.map((item) =>
			item.type === 'user' || item.type === 'assistant' ? item.text : ''
		);
		expect(texts).toEqual(['older-user', 'older-assistant', 'recent-user', 'recent-assistant']);
		expect(chatStore.items.map((item) => item.id).slice(-recentIds.length)).toEqual(recentIds);
		expect(chatStore.hasMoreHistory).toBe(false);
		expect(vi.mocked(getSessionMessages).mock.calls.some((call) => call[1]?.before)).toBe(true);
	});
});
