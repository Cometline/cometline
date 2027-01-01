import { afterEach, describe, expect, it, vi } from 'vitest';
import { activeSpaceId } from '#lib/space-id.js';
import {
	apiErrorMessage,
	createHandoff,
	createJob,
	createMemory,
	createScheduledJob,
	createSession,
	deleteMedia,
	deleteMemory,
	listAllSessions,
	listJobs,
	listMedia,
	listMemories,
	listScheduledJobs,
	mediaContentURL,
	searchMemories,
	searchSpace,
	startRuntimeEventStream,
	streamMessage,
	streamSessionEvents,
	UnexpectedStreamEndError
} from './cometmind';

vi.mock('#lib/space-id.js', () => ({ activeSpaceId: vi.fn(() => 'minako') }));

describe('space requests', () => {
	function captureRequests(response: unknown = {}) {
		const requests: Request[] = [];
		vi.stubGlobal('fetch', async (request: Request) => {
			requests.push(request);
			return Response.json(response);
		});
		return requests;
	}

	function queryOf(request: Request) {
		return Object.fromEntries(new URL(request.url).searchParams);
	}

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.mocked(activeSpaceId).mockReset();
	});

	it('lists all workspaces in the current space and honors explicit session owners', async () => {
		const requests = captureRequests({ sessions: [] });

		await listAllSessions();
		vi.mocked(activeSpaceId).mockReturnValue('souma');
		await listAllSessions();
		await listAllSessions('minako');
		await createSession({ workspace_id: 'work' });
		await createSession({ workspace_id: 'work', persona_id: 'minako' });

		expect(requests.slice(0, 3).map(queryOf)).toEqual([
			{ all: 'true', persona_id: 'minako' },
			{ all: 'true', persona_id: 'souma' },
			{ all: 'true', persona_id: 'minako' }
		]);
		expect(await requests[3].json()).toEqual({ workspace_id: 'work', persona_id: 'souma' });
		expect(await requests[4].json()).toEqual({ workspace_id: 'work', persona_id: 'minako' });
	});

	it('scopes job and schedule lists and creates without losing filters or explicit owners', async () => {
		const requests = captureRequests();
		await listJobs({ status: 'todo' });
		await listScheduledJobs();
		await listJobs({ persona_id: 'souma' });
		await createJob({ description: 'review' });
		await createScheduledJob({ description: 'ship', run_at: 123 });
		await createScheduledJob({ description: 'later', run_at: 456, persona_id: 'souma' });

		expect(requests.slice(0, 3).map(queryOf)).toEqual([
			{ status: 'todo', persona_id: 'minako' },
			{ persona_id: 'minako' },
			{ persona_id: 'souma' }
		]);
		expect(await requests[3].json()).toEqual({ description: 'review', persona_id: 'minako' });
		expect(await requests[4].json()).toEqual({
			description: 'ship',
			run_at: 123,
			persona_id: 'minako'
		});
		expect(await requests[5].json()).toEqual({
			description: 'later',
			run_at: 456,
			persona_id: 'souma'
		});
	});

	it('requests the active space for memory lists, search and creation', async () => {
		const requests = captureRequests({ memories: [] });
		await listMemories();
		await searchMemories('spec', 3);
		await createMemory({ content: 'work note' });
		await createMemory({ content: 'other note', persona_id: 'souma' });

		expect(queryOf(requests[0])).toEqual({ persona_id: 'minako' });
		expect(await requests[1].json()).toEqual({ query: 'spec', limit: 3, persona_id: 'minako' });
		expect(await requests[2].json()).toEqual({ content: 'work note', persona_id: 'minako' });
		expect(await requests[3].json()).toEqual({ content: 'other note', persona_id: 'minako' });
	});

	it('keeps gallery content URLs in the space requested for the list', async () => {
		const requests = captureRequests({ items: [{ id: 'a/b' }] });
		const current = listMedia({ kind: 'image' });
		vi.mocked(activeSpaceId).mockReturnValue('souma');
		const other = await listMedia({ persona_id: 'custom & space' });

		expect(queryOf(requests[0])).toEqual({ kind: 'image', persona_id: 'minako' });
		expect(queryOf(requests[1])).toEqual({ persona_id: 'custom & space' });
		expect((await current).items[0].url).toBe(
			'http://127.0.0.1:7700/api/v1/media/a%2Fb/content?persona_id=minako'
		);
		expect(other.items[0].url).toContain('/a%2Fb/content?persona_id=custom%20%26%20space');
		expect(mediaContentURL('a/b')).toContain('/a%2Fb/content?persona_id=souma');
	});

	it('sends the requesting space when deleting notes and gallery items', async () => {
		const requests = captureRequests();
		await deleteMemory('note');
		await deleteMedia('image', 'souma');

		expect(requests.map(queryOf)).toEqual([{ persona_id: 'minako' }, { persona_id: 'souma' }]);
	});

	it('searches the foreground or the explicit space of a calling session', async () => {
		const result = { hits: [{ session_id: 'review', title: 'Review', excerpt: 'ship it' }] };
		const requests = captureRequests(result);
		expect(await searchSpace({ q: 'ship it' })).toEqual(result);
		await searchSpace({ q: 'ship it', from_session_id: 'morning', persona_id: 'souma' });

		expect(new URL(requests[0].url).pathname).toBe('/api/v1/spaces/search');
		expect(queryOf(requests[0])).toEqual({ q: 'ship it', persona_id: 'minako' });
		expect(queryOf(requests[1])).toEqual({
			q: 'ship it',
			from_session_id: 'morning',
			persona_id: 'souma'
		});
	});

	it('posts a JSON handoff with files to a continuing session and returns the card', async () => {
		const card = { session_id: 'review', status: 'pending' as const };
		const requests = captureRequests(card);
		const body = {
			to_persona_id: 'souma',
			text: '2+2?',
			target_session_id: 'review',
			file_ids: ['a']
		};
		expect(await createHandoff('morning', body)).toEqual(card);
		expect(requests[0].method).toBe('POST');
		expect(new URL(requests[0].url).pathname).toBe('/api/v1/sessions/morning/handoffs');
		expect(requests[0].headers.get('Content-Type')).toBe('application/json');
		expect(await requests[0].json()).toEqual(body);
	});
});

function sseResponse(body: string): Response {
	const encoder = new TextEncoder();
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(encoder.encode(body));
			controller.close();
		}
	});
	return new Response(stream, {
		status: 200,
		headers: { 'Content-Type': 'text/event-stream' }
	});
}

describe('apiErrorMessage', () => {
	it('extracts a simple backend error response', () => {
		expect(
			apiErrorMessage({ error: 'backup destination is unavailable' }, 'Backup failed')
		).toBe('backup destination is unavailable');
	});

	it('extracts a structured backend error response', () => {
		expect(
			apiErrorMessage(
				{ error: { code: 'backup_failed', message: 'database snapshot failed' } },
				'Backup failed'
			)
		).toBe('database snapshot failed');
	});

	it('prefers an actionable lifecycle hint over the raw error', () => {
		expect(
			apiErrorMessage(
				{ error: 'connect: context deadline exceeded', error_hint: 'Click Reconnect.' },
				'Reconnect failed'
			)
		).toBe('Click Reconnect.');
	});

	it('uses the fallback for unknown values', () => {
		expect(apiErrorMessage({ nope: true }, 'Backup failed')).toBe('Backup failed');
	});
});

describe('startRuntimeEventStream', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('reconciles persisted state before reconnecting the runtime stream', async () => {
		const order: string[] = [];
		vi.stubGlobal(
			'fetch',
			vi.fn().mockImplementation(async () => {
				order.push('connect');
				throw new Error('offline');
			})
		);
		const reconcile = vi.fn().mockImplementation(async () => {
			order.push('reconcile');
		});

		const stop = startRuntimeEventStream(vi.fn(), reconcile);
		await vi.waitFor(() => expect(reconcile).toHaveBeenCalledOnce());
		stop();

		expect(order.slice(0, 2)).toEqual(['reconcile', 'connect']);
	});
});

describe('streamMessage', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('rejects when the SSE connection ends without a done event', async () => {
		vi.stubGlobal(
			'fetch',
			vi
				.fn()
				.mockResolvedValue(sseResponse('data: {"type":"text_delta","delta":"partial"}\n\n'))
		);

		const events: string[] = [];
		const consume = async () => {
			for await (const event of streamMessage('session-1', { text: 'hello' })) {
				events.push(event.type);
			}
		};

		await expect(consume()).rejects.toBeInstanceOf(UnexpectedStreamEndError);
		expect(events).toEqual(['text_delta']);
	});

	it('accepts an explicit done event as a successful terminal frame', async () => {
		vi.stubGlobal(
			'fetch',
			vi
				.fn()
				.mockResolvedValue(
					sseResponse(
						'data: {"type":"text_delta","delta":"complete"}\n\n' +
							'data: {"type":"done"}\n\n'
					)
				)
		);

		const events: string[] = [];
		for await (const event of streamMessage('session-1', { text: 'hello' })) {
			events.push(event.type);
		}

		expect(events).toEqual(['text_delta', 'done']);
	});
});

describe('streamSessionEvents', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('uses GET and yields replay through the terminal event', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValue(
				sseResponse(
					'data: {"type":"text_delta","delta":"replayed"}\n\n' +
						'data: {"type":"done"}\n\n'
				)
			);
		vi.stubGlobal('fetch', fetchMock);

		const events = [];
		for await (const event of streamSessionEvents('session/1')) events.push(event);

		expect(fetchMock).toHaveBeenCalledWith(
			'http://127.0.0.1:7700/api/v1/sessions/session%2F1/events',
			expect.objectContaining({ method: 'GET', cache: 'no-store' })
		);
		expect(events).toEqual([{ type: 'text_delta', delta: 'replayed' }, { type: 'done' }]);
	});
});
