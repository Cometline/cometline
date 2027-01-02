import { vi } from 'vitest';
import type { ContextCompactionResult } from '#lib/generated/cometmind-api/index.js';
import type { PostMessageRequest, Session, StreamEvent, TranscriptItem } from '#lib/types.js';

export class FakeApiError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		message = code
	) {
		super(message);
	}
}

export class FakeQueuedTurnError extends Error {
	constructor(
		readonly id: string | undefined,
		readonly status: string
	) {
		super('queued');
	}
}

export function gate<T = void>() {
	let resolve!: (value: T) => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

export function fakeSession(id: string, overrides: Partial<Session> = {}): Session {
	return {
		id,
		workspace_id: 'ws-1',
		workspace_path: '/ws',
		title: 'Updated',
		model_id: 'model',
		provider_id: 'provider',
		status: 'active',
		origin: 'user',
		token_usage: { input_tokens: 0, output_tokens: 0, cache_read: 0, cache_write: 0 },
		pinned: false,
		agent_mode: 'auto',
		running: false,
		created_at: 0,
		updated_at: 0,
		...overrides
	};
}

export class FakeRun {
	#events: StreamEvent[] = [];
	#wake = gate();
	#ended = false;

	constructor(readonly sessionId: string) {}

	emit(event: StreamEvent) {
		this.#events.push(event);
		this.#wake.resolve();
	}

	pop(id: string, text: string) {
		this.emit({ type: 'queue_popped', source: 'user', id, text, session_id: this.sessionId });
	}

	finish(reply = 'ok') {
		this.emit({ type: 'text_delta', delta: reply });
		this.emit({ type: 'done' });
		this.#ended = true;
	}

	async *stream(signal?: AbortSignal): AsyncGenerator<StreamEvent> {
		signal?.addEventListener('abort', () => this.#wake.resolve(), { once: true });
		while (true) {
			if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
			const event = this.#events.shift();
			if (event) {
				yield event;
				continue;
			}
			if (this.#ended) return;
			this.#wake = gate();
			await this.#wake.promise;
		}
	}
}

/** In-memory CometMind with the server's one-run-per-session and queue rules. */
export function createFakeTurnClient() {
	const sessions = new Map<string, Session>();
	const transcripts = new Map<string, TranscriptItem[]>();
	const runs = new Map<string, FakeRun>();
	const serverQueue = new Map<string, { id: string; request: PostMessageRequest }[]>();
	const sent: { sessionId: string; request: PostMessageRequest }[] = [];
	const state = { autoFinish: true, nextId: 0 };

	function session(id: string) {
		return sessions.get(id) ?? fakeSession(id);
	}

	function patch(id: string, overrides: Partial<Session>) {
		sessions.set(id, { ...session(id), ...overrides });
	}

	function startRun(id: string) {
		const run = new FakeRun(id);
		runs.set(id, run);
		patch(id, { running: true });
		const finish = run.finish.bind(run);
		run.finish = (reply) => {
			runs.delete(id);
			patch(id, { running: false });
			finish(reply);
		};
		return run;
	}

	function enqueue(id: string, request: PostMessageRequest) {
		const items = serverQueue.get(id) ?? [];
		if (items.some((item) => item.request.text === request.text)) {
			return { status: 'duplicate' } as { id?: string; status: string };
		}
		const itemId = `srv-${++state.nextId}`;
		serverQueue.set(id, [...items, { id: itemId, request }]);
		return { id: itemId, status: 'queued' };
	}

	const client = {
		CometMindApiError: FakeApiError,
		QueuedTurnError: FakeQueuedTurnError,
		isSessionNotFoundError: () => false,
		getSession: vi.fn(async (id: string) => session(id)),
		getSessionMessages: vi.fn(async (id: string) => ({
			session_id: id,
			items: transcripts.get(id) ?? []
		})),
		listChildSessions: vi.fn(async () => ({ sessions: [] as Session[] })),
		streamMessage: vi.fn(async function* (
			id: string,
			request: PostMessageRequest,
			signal?: AbortSignal
		) {
			sent.push({ sessionId: id, request });
			if (session(id).compacting) throw new FakeApiError(409, 'session_compacting');
			if (runs.has(id)) {
				const admitted = enqueue(id, request);
				throw new FakeQueuedTurnError(admitted.id, admitted.status);
			}
			const run = startRun(id);
			if (state.autoFinish) run.finish();
			yield* run.stream(signal);
		}),
		streamSessionEvents: vi.fn(async function* (id: string, signal?: AbortSignal) {
			const run = runs.get(id);
			if (!run) throw new FakeApiError(409, 'no_active_run');
			yield* run.stream(signal);
		}),
		enqueueSessionPrompt: vi.fn(async (id: string, request: PostMessageRequest) => {
			if (session(id).compacting) {
				throw new Error('{"error":{"code":"session_compacting"}}');
			}
			if (!runs.has(id)) throw new Error('{"error":{"code":"session_idle"}}');
			return enqueue(id, request);
		}),
		deleteQueuedPrompt: vi.fn(async (id: string, itemId: string) => {
			serverQueue.set(
				id,
				(serverQueue.get(id) ?? []).filter((item) => item.id !== itemId)
			);
		}),
		abortSession: vi.fn(async (id: string) => {
			runs.get(id)?.finish();
			return { status: 'aborting' };
		}),
		compactSessionContext: vi.fn(
			async (_id: string): Promise<ContextCompactionResult> => ({ status: 'compacted' })
		)
	};

	return {
		client,
		state,
		sent,
		sentTexts: (id: string) =>
			sent.filter((item) => item.sessionId === id).map((item) => item.request.text),
		session,
		patch,
		transcripts,
		startRun,
		run: (id: string) => {
			const run = runs.get(id);
			if (!run) throw new Error(`no run for ${id}`);
			return run;
		},
		serverQueue: (id: string) => (serverQueue.get(id) ?? []).map((item) => item.id),
		/** Makes the next send fail before the server starts a run. */
		failNextSend(error: unknown) {
			client.streamMessage.mockImplementationOnce(async function* (id, request) {
				sent.push({ sessionId: id, request });
				throw error;
				yield { type: 'done' };
			});
		}
	};
}

export const fakeServer = createFakeTurnClient();

let sessionCount = 0;
export function nextSessionId() {
	return `turn-session-${++sessionCount}`;
}
