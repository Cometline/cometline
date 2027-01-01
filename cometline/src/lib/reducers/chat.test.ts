import { describe, expect, it } from 'vitest';
import { initChatState, reduceChatState } from './chat';
import type { StreamEvent } from '#lib/types.js';
import { getReasoningSegments, anyReasoningPending } from '#lib/features/chat/reasoning.js';

describe('reduceChatState', () => {
	it('returns a new state without mutating the input', () => {
		const before = initChatState();
		const after = reduceChatState(before, { type: 'text_delta', delta: 'hi' });
		expect(after).not.toBe(before);
		expect(before.items).toHaveLength(0);
		expect(after.items).toHaveLength(1);
	});

	it('accumulates text deltas into one assistant item', () => {
		let state = initChatState();
		state = reduceChatState(state, { type: 'text_delta', delta: 'Hello' });
		state = reduceChatState(state, { type: 'text_delta', delta: ' world' });
		expect(state.items).toHaveLength(1);
		const assistant = state.items[0];
		expect(assistant.type).toBe('assistant');
		if (assistant.type !== 'assistant') return;
		expect(assistant.text).toBe('Hello world');
		expect(state.assistant?.text).toBe('Hello world');
	});

	it('attaches assistant_image events to the current assistant bubble', () => {
		let state = initChatState();
		state = reduceChatState(state, {
			type: 'assistant_image',
			id: 'img1',
			media_type: 'image/png',
			alt: 'shot',
			data_url: 'data:image/png;base64,aaaa'
		});
		expect(state.items).toHaveLength(1);
		const assistant = state.items[0];
		expect(assistant.type).toBe('assistant');
		if (assistant.type !== 'assistant') return;
		expect(assistant.images).toEqual([
			{ id: 'img1', media_type: 'image/png', alt: 'shot', data: 'aaaa' }
		]);
	});

	it('attaches assistant_video events to the current assistant bubble', () => {
		let state = initChatState();
		state = reduceChatState(state, {
			type: 'assistant_video',
			id: 'vid1',
			media_type: 'video/mp4',
			alt: 'clip'
		});
		const assistant = state.items[0];
		expect(assistant.type).toBe('assistant');
		if (assistant.type !== 'assistant') return;
		expect(assistant.images).toEqual([{ id: 'vid1', media_type: 'video/mp4', alt: 'clip' }]);
	});

	it('reuses unchanged item references on streaming deltas', () => {
		const user = {
			id: 'user-1',
			type: 'user' as const,
			text: 'question'
		};
		let state = initChatState();
		state = reduceChatState(state, { type: 'text_delta', delta: 'Hi' });
		state = { ...state, items: [user, ...state.items] };
		state = reduceChatState(state, { type: 'text_delta', delta: ' there' });
		expect(state.items[0]).toBe(user);
	});

	it('attaches reasoning to the assistant bubble', () => {
		let state = initChatState();
		state = reduceChatState(state, { type: 'reasoning_start' });
		state = reduceChatState(state, { type: 'reasoning_delta', text: 'think' });
		expect(state.items).toHaveLength(1);
		const assistant = state.items[0];
		expect(assistant.type).toBe('assistant');
		if (assistant.type !== 'assistant') return;
		expect(getReasoningSegments(assistant.reasoning)).toEqual([
			{ text: 'think', pending: true }
		]);
	});

	it('flushes reasoning when text begins', () => {
		let state = initChatState();
		state = reduceChatState(state, { type: 'reasoning_delta', text: 'plan: ' });
		state = reduceChatState(state, { type: 'text_delta', delta: 'answer' });
		const assistant = state.items[0];
		expect(assistant.type).toBe('assistant');
		if (assistant.type !== 'assistant') return;
		expect(assistant.text).toBe('answer');
		expect(getReasoningSegments(assistant.reasoning)).toEqual([
			{ text: 'plan: ', pending: false }
		]);
	});

	it('separates a new reply after another thinking round', () => {
		let state = initChatState();
		state = reduceChatState(state, { type: 'text_delta', delta: 'I found one source.' });
		state = reduceChatState(state, { type: 'reasoning_start' });
		state = reduceChatState(state, { type: 'reasoning_delta', text: 'Find another source.' });
		state = reduceChatState(state, { type: 'text_delta', delta: 'Here is another source.' });

		const assistant = state.items[0];
		expect(assistant.type).toBe('assistant');
		if (assistant.type !== 'assistant') return;
		expect(assistant.text).toBe('I found one source.\n\nHere is another source.');
	});

	it('creates tool items and updates them on result', () => {
		let state = initChatState();
		state = reduceChatState(state, {
			type: 'tool_call',
			id: 'tc-1',
			tool: 'read_file',
			input: { path: 'README.md' }
		});
		expect(state.items.map((item) => item.type)).toEqual(['assistant', 'tool']);
		const tool = state.items[1];
		expect(tool.type).toBe('tool');
		if (tool.type !== 'tool') return;
		expect(tool.toolId).toBe('tc-1');
		expect(tool.pending).toBe(true);
		expect(tool.startedAt).toBeTypeOf('number');

		state = reduceChatState(state, {
			type: 'tool_result',
			id: 'tc-1',
			tool: 'read_file',
			output: 'ok'
		});
		const updated = state.items[1];
		expect(updated.type).toBe('tool');
		if (updated.type !== 'tool') return;
		expect(updated.output).toBe('ok');
		expect(updated.pending).toBe(false);
		expect(updated.startedAt).toBeTypeOf('number');
		expect(updated.durationMs).toBeTypeOf('number');
	});

	it('creates an assistant before the first tool_call for attribution order', () => {
		let state = initChatState();
		state = reduceChatState(state, {
			type: 'tool_call',
			id: 'tc-1',
			tool: 'read_file',
			input: { path: 'README.md' }
		});
		expect(state.items[0]).toMatchObject({ type: 'assistant', text: '' });
		expect(state.items[1]).toMatchObject({ type: 'tool', toolId: 'tc-1', pending: true });
		expect(state.assistant?.id).toBe(state.items[0].id);
	});

	it('updates a pending tool with its completed input', () => {
		let state = initChatState();
		state = reduceChatState(state, {
			type: 'tool_call',
			id: 'tc-1',
			tool: 'read_file',
			input: {}
		});
		state = reduceChatState(state, {
			type: 'tool_call',
			id: 'tc-1',
			tool: 'read_file',
			input: { path: 'README.md' }
		});

		expect(state.items.map((item) => item.type)).toEqual(['assistant', 'tool']);
		expect(state.items[1]).toMatchObject({
			type: 'tool',
			toolId: 'tc-1',
			input: { path: 'README.md' },
			pending: true
		});
	});

	it('updates assistant activity on turn_status', () => {
		let state = initChatState();
		state = reduceChatState(state, {
			type: 'turn_status',
			phase: 'compacting_context'
		});
		const assistant = state.items[0];
		expect(assistant.type).toBe('assistant');
		if (assistant.type !== 'assistant') return;
		expect(assistant.activityPhase).toBe('compacting_context');
		expect(assistant.activityMessage).toContain('Summarizing');
	});

	it('stores context_budget snapshots for the composer ring', () => {
		let state = initChatState();
		state = reduceChatState(state, {
			type: 'context_budget',
			estimated: 12_000,
			available: 125_952,
			context_window: 128_000
		});
		expect(state.contextBudget).toEqual({
			estimated: 12_000,
			available: 125_952,
			contextWindow: 128_000,
			compacted: false
		});
		state = reduceChatState(state, {
			type: 'context_budget',
			estimated: 8_000,
			available: 125_952,
			context_window: 128_000,
			compacted: true
		});
		expect(state.contextBudget?.estimated).toBe(8_000);
		expect(state.contextBudget?.compacted).toBe(true);
	});

	it('preserves memory buckets from live injection events', () => {
		const state = reduceChatState(initChatState(), {
			type: 'memory_injected',
			memories: [
				{
					id: 'pref-1',
					content: 'Use concise replies',
					kind: 'preference',
					bucket: 'preference',
					similarity: 1,
					effective_weight: 1
				}
			]
		});

		expect(state.items.map((item) => item.type)).toEqual(['assistant', 'memory']);
		expect(state.items[1]).toMatchObject({
			type: 'memory',
			memories: [{ id: 'pref-1', bucket: 'preference' }]
		});
	});

	it('settles reasoning on step_finish', () => {
		let state = initChatState();
		state = reduceChatState(state, { type: 'reasoning_delta', text: 'done' });
		state = reduceChatState(state, {
			type: 'step_finish',
			usage: { input_tokens: 0, output_tokens: 0, cache_read: 0, cache_write: 0 }
		});
		const assistant = state.items[0];
		expect(assistant.type).toBe('assistant');
		if (assistant.type !== 'assistant') return;
		expect(anyReasoningPending(assistant)).toBe(false);
		expect(assistant.pending).toBe(false);
	});

	it('removes empty assistants on done', () => {
		let state = initChatState();
		state = reduceChatState(state, { type: 'reasoning_start' });
		state = reduceChatState(state, { type: 'done' });
		expect(state.items).toHaveLength(0);
		expect(state.assistant).toBeNull();
	});

	it('appends an error item on error events', () => {
		let state = initChatState();
		state = reduceChatState(state, { type: 'text_delta', delta: 'partial' });
		state = reduceChatState(state, { type: 'error', message: 'something broke' });
		expect(state.items).toHaveLength(2);
		expect(state.items[0].type).toBe('assistant');
		expect(state.items[1].type).toBe('error');
		if (state.items[1].type !== 'error') return;
		expect(state.items[1].text).toBe('something broke');
		expect(state.error).toBe('something broke');
		expect(state.assistant?.id).toBe(state.items[0].id);
	});

	it('rewrites provider header-timeout errors into a readable message', () => {
		let state = initChatState();
		state = reduceChatState(state, {
			type: 'error',
			message:
				'openai: http: Post "https://api.example.com/v1/chat/completions": context deadline exceeded (Client.Timeout exceeded while awaiting headers)'
		});
		expect(state.items).toHaveLength(2);
		expect(state.items[0].type).toBe('assistant');
		expect(state.items[1].type).toBe('error');
		if (state.items[1].type !== 'error') return;
		expect(state.items[1].text).toContain('did not start responding');
		expect(state.items[1].text).not.toContain('Client.Timeout');
	});

	it('rewrites stream idle timeout errors into a readable message', () => {
		let state = initChatState();
		state = reduceChatState(state, {
			type: 'error',
			message: 'cometsdk: openai: stream idle timeout after 10m0s'
		});
		expect(state.items).toHaveLength(2);
		expect(state.items[1].type).toBe('error');
		if (state.items[1].type !== 'error') return;
		expect(state.items[1].text).toContain('went quiet for about 10 minutes');
		expect(state.items[1].text).not.toContain('stream idle timeout after');
	});

	it('rewrites 401 auth errors into a settings hint', () => {
		let state = initChatState();
		state = reduceChatState(state, {
			type: 'error',
			message: 'cometsdk: openai: authentication failed (HTTP 401)'
		});
		expect(state.items).toHaveLength(2);
		if (state.items[1].type !== 'error') return;
		expect(state.items[1].text).toContain('API key is invalid or missing');
	});

	it('keeps streaming deltas in one paragraph until a tool breaks them', () => {
		const events: StreamEvent[] = [
			{ type: 'text_delta', delta: 'Let me ' },
			{ type: 'text_delta', delta: 'check.' }
		];
		let state = initChatState();
		for (const event of events) {
			state = reduceChatState(state, event);
		}
		expect(state.items[0]).toMatchObject({ type: 'assistant', text: 'Let me check.' });
	});

	it('does not split a sentence when reasoning starts before the next delta', () => {
		const events: StreamEvent[] = [
			{ type: 'text_delta', delta: 'stable' },
			{ type: 'reasoning_start' },
			{ type: 'text_delta', delta: ' recovered answer' }
		];
		let state = initChatState();
		for (const event of events) {
			state = reduceChatState(state, event);
		}
		expect(state.items[0]).toMatchObject({
			type: 'assistant',
			text: 'stable recovered answer'
		});
	});

	it('separates text across tool calls in one assistant bubble', () => {
		const events: StreamEvent[] = [
			{ type: 'text_delta', delta: 'Let me check.\n' },
			{ type: 'tool_call', id: 'tc-1', tool: 'list_dir', input: { path: '.' } },
			{ type: 'tool_result', id: 'tc-1', tool: 'list_dir', output: 'src\nREADME.md' },
			{ type: 'text_delta', delta: 'Found it.' },
			{ type: 'done' }
		];
		let state = initChatState();
		for (const event of events) {
			state = reduceChatState(state, event);
		}
		expect(state.items).toHaveLength(2);
		expect(state.items[0].type).toBe('assistant');
		if (state.items[0].type !== 'assistant') return;
		expect(state.items[0].text).toBe('Let me check.\n\nFound it.');
		expect(state.items[1].type).toBe('tool');
	});

	it('clears pending tools on done', () => {
		let state = initChatState();
		state = reduceChatState(state, {
			type: 'tool_call',
			id: 'tc-1',
			tool: 'read_file',
			input: { path: 'README.md' }
		});
		state = reduceChatState(state, { type: 'done' });
		expect(state.items.map((item) => item.type)).toEqual(['assistant', 'tool']);
		const tool = state.items.find((item) => item.type === 'tool');
		expect(tool?.type).toBe('tool');
		if (tool?.type !== 'tool') return;
		expect(tool.pending).toBe(false);
		expect(tool.durationMs).toBeTypeOf('number');
		expect(tool.error).toBe('Interrupted before the tool call finished.');
	});

	it('marks nil-input pending tools as interrupted on done', () => {
		let state = initChatState();
		state = reduceChatState(state, {
			type: 'tool_call',
			id: 'tc-1',
			tool: 'write_file',
			input: null as unknown as Record<string, unknown>
		});
		state = reduceChatState(state, { type: 'done' });
		const tool = state.items.find((item) => item.type === 'tool');
		expect(tool?.type).toBe('tool');
		if (tool?.type !== 'tool') return;
		expect(tool.pending).toBe(false);
		expect(tool.error).toBe('Interrupted before the tool call finished.');
	});

	it('keeps one assistant across step boundaries and tool results', () => {
		const events: StreamEvent[] = [
			{ type: 'reasoning_delta', text: 'Need to inspect files.' },
			{
				type: 'step_finish',
				usage: { input_tokens: 0, output_tokens: 0, cache_read: 0, cache_write: 0 }
			},
			{ type: 'tool_call', id: 'tc-1', tool: 'read_file', input: { path: 'main.go' } },
			{ type: 'tool_result', id: 'tc-1', tool: 'read_file', output: 'package main' },
			{ type: 'text_delta', delta: 'The file contains Go code.' }
		];
		let state = initChatState();
		for (const event of events) {
			state = reduceChatState(state, event);
		}

		expect(state.items).toHaveLength(2);
		expect(state.items[0].type).toBe('assistant');
		if (state.items[0].type !== 'assistant') return;
		expect(getReasoningSegments(state.items[0].reasoning)).toEqual([
			{ text: 'Need to inspect files.', pending: false }
		]);
		expect(anyReasoningPending(state.items[0])).toBe(false);
		expect(state.items[0].text).toBe('The file contains Go code.');

		expect(state.items[1].type).toBe('tool');
		if (state.items[1].type !== 'tool') return;
		expect(state.items[1].output).toBe('package main');
		expect(state.items[1].pending).toBe(false);
	});

	it('merges text that arrives after a reasoning step finish into the reasoning assistant', () => {
		const events: StreamEvent[] = [
			{ type: 'reasoning_delta', text: 'I have enough context.' },
			{
				type: 'step_finish',
				usage: { input_tokens: 0, output_tokens: 0, cache_read: 0, cache_write: 0 }
			},
			{ type: 'text_delta', delta: 'Here is the final answer.' },
			{ type: 'done' }
		];
		let state = initChatState();
		for (const event of events) {
			state = reduceChatState(state, event);
		}

		expect(state.items).toHaveLength(1);
		const assistant = state.items[0];
		expect(assistant.type).toBe('assistant');
		if (assistant.type !== 'assistant') return;
		expect(getReasoningSegments(assistant.reasoning)).toEqual([
			{ text: 'I have enough context.', pending: false }
		]);
		expect(assistant.text).toBe('Here is the final answer.');
	});

	it('creates separate reasoning segments across tool rounds', () => {
		const events: StreamEvent[] = [
			{ type: 'reasoning_delta', text: 'think1' },
			{
				type: 'step_finish',
				usage: { input_tokens: 0, output_tokens: 0, cache_read: 0, cache_write: 0 }
			},
			{ type: 'tool_call', id: 'tc-1', tool: 'read_file', input: { path: 'main.go' } },
			{ type: 'reasoning_start' },
			{ type: 'reasoning_delta', text: 'think2' },
			{ type: 'text_delta', delta: 'answer' },
			{ type: 'done' }
		];
		let state = initChatState();
		for (const event of events) {
			state = reduceChatState(state, event);
		}

		const assistant = state.items[0];
		expect(assistant.type).toBe('assistant');
		if (assistant.type !== 'assistant') return;
		expect(getReasoningSegments(assistant.reasoning)).toEqual([
			{ text: 'think1', pending: false },
			{ text: 'think2', pending: false }
		]);
		expect(assistant.text).toBe('answer');

		const tool = state.items[1];
		expect(tool.type).toBe('tool');
		if (tool.type !== 'tool') return;
		expect(tool.afterSegment).toBe(0);
	});

	it('merges message progress after tool entries into the same stream', () => {
		let state = initChatState();
		state = reduceChatState(state, {
			type: 'subagent_started',
			child_session_id: 'child-1',
			purpose: 'Run tests',
			agent_name: 'opencode'
		});
		state = reduceChatState(state, {
			type: 'subagent_progress',
			child_session_id: 'child-1',
			progress_kind: 'message',
			progress_text: 'Which '
		});
		state = reduceChatState(state, {
			type: 'subagent_progress',
			child_session_id: 'child-1',
			progress_kind: 'tool_call',
			progress_text: 'bash (pending)'
		});
		state = reduceChatState(state, {
			type: 'subagent_progress',
			child_session_id: 'child-1',
			progress_kind: 'message',
			progress_text: 'branch?'
		});

		const card = state.items.find((item) => item.type === 'subagent');
		expect(card?.type).toBe('subagent');
		if (card?.type !== 'subagent') return;
		expect(card.progress).toEqual([
			{ kind: 'stream', channel: 'message', text: 'Which branch?' },
			{ kind: 'tool', title: 'bash', status: 'pending', calls: 1 }
		]);
	});

	it('counts repeated subagent tool calls while keeping one tool type entry', () => {
		let state = initChatState();
		state = reduceChatState(state, {
			type: 'subagent_started',
			child_session_id: 'child-1',
			purpose: 'Run tests',
			agent_name: 'opencode'
		});
		state = reduceChatState(state, {
			type: 'subagent_progress',
			child_session_id: 'child-1',
			progress_kind: 'tool_call',
			progress_text: 'bash (running)'
		});
		state = reduceChatState(state, {
			type: 'subagent_progress',
			child_session_id: 'child-1',
			progress_kind: 'tool_call_update',
			progress_text: 'bash (completed)'
		});
		state = reduceChatState(state, {
			type: 'subagent_progress',
			child_session_id: 'child-1',
			progress_kind: 'tool_call',
			progress_text: 'bash (running)'
		});

		const card = state.items.find((item) => item.type === 'subagent');
		expect(card?.type).toBe('subagent');
		if (card?.type !== 'subagent') return;
		expect(card.progress).toEqual([
			{ kind: 'tool', title: 'bash', status: 'running', calls: 2 }
		]);
	});

	it('stores general subagent status and tool progress as separate chips', () => {
		let state = initChatState();
		state = reduceChatState(state, {
			type: 'subagent_started',
			child_session_id: 'child-1',
			purpose: 'Research hermes-agent',
			agent_name: 'cometmind'
		});
		state = reduceChatState(state, {
			type: 'subagent_progress',
			child_session_id: 'child-1',
			progress_kind: 'status',
			progress_text: 'contacting_model'
		});
		state = reduceChatState(state, {
			type: 'subagent_progress',
			child_session_id: 'child-1',
			progress_kind: 'status',
			progress_text: 'composing_response'
		});
		state = reduceChatState(state, {
			type: 'subagent_progress',
			child_session_id: 'child-1',
			progress_kind: 'tool',
			progress_text: 'web_fetch'
		});
		state = reduceChatState(state, {
			type: 'subagent_progress',
			child_session_id: 'child-1',
			progress_kind: 'error',
			progress_text: 'max_steps_exceeded'
		});

		const card = state.items.find((item) => item.type === 'subagent');
		expect(card?.type).toBe('subagent');
		if (card?.type !== 'subagent') return;
		expect(card.agentName).toBe('cometmind');
		expect(card.progress).toEqual([
			{ kind: 'status', text: 'contacting model' },
			{ kind: 'status', text: 'composing response' },
			{ kind: 'tool', title: 'web_fetch', status: 'running', calls: 1 },
			{ kind: 'status', text: 'error: max steps exceeded' }
		]);
	});

	it('maps max-step subagent finishes to incomplete status', () => {
		let state = initChatState();
		state = reduceChatState(state, {
			type: 'subagent_started',
			child_session_id: 'child-1',
			purpose: 'Research task',
			agent_name: 'cometmind'
		});
		state = reduceChatState(state, {
			type: 'subagent_finished',
			child_session_id: 'child-1',
			delegation_status: 'failed',
			summary:
				'Partial progress from tool calls:\n- web_fetch: results\n\n(Step limit reached — research incomplete.)'
		});

		const card = state.items.find((item) => item.type === 'subagent');
		expect(card?.type).toBe('subagent');
		if (card?.type !== 'subagent') return;
		expect(card.status).toBe('incomplete');
		expect(card.summary).toContain('Partial progress from tool calls');
	});

	it('removes partial stream output before a recovered attempt continues', () => {
		let state = initChatState();
		state = reduceChatState(state, { type: 'text_delta', delta: 'stable' });
		state = reduceChatState(state, { type: 'reasoning_start' });
		state = reduceChatState(state, { type: 'reasoning_delta', text: 'partial thought' });
		state = reduceChatState(state, { type: 'text_delta', delta: ' partial answer' });
		state = reduceChatState(state, {
			type: 'turn_recover',
			text_chars: ' partial answer'.length,
			reasoning_chars: 'partial thought'.length
		});
		state = reduceChatState(state, { type: 'text_delta', delta: ' recovered answer' });

		const assistant = state.items.find((item) => item.type === 'assistant');
		expect(assistant?.type).toBe('assistant');
		if (assistant?.type !== 'assistant') return;
		expect(assistant.text).toBe('stable recovered answer');
		expect(assistant.reasoning).toBeDefined();
		if (!assistant.reasoning) return;
		expect(assistant.reasoning.segments).toBeDefined();
		if (!assistant.reasoning.segments) return;
		expect(assistant.reasoning.segments.at(-1)?.text).toBe('');
	});

	it('opens a new user message and response bubble when a user prompt is popped', () => {
		let state = reduceChatState(initChatState(), { type: 'text_delta', delta: 'old answer' });
		state = reduceChatState(state, {
			type: 'queue_popped',
			source: 'user',
			id: 'q-1',
			text: 'do this instead',
			display_text: 'do this instead'
		});
		state = reduceChatState(state, { type: 'text_delta', delta: 'new answer' });

		expect(state.items.map((item) => item.type)).toEqual(['assistant', 'user', 'assistant']);
		expect(state.items[0]).toMatchObject({
			type: 'assistant',
			text: 'old answer',
			pending: false
		});
		expect(state.items[1]).toMatchObject({ type: 'user', text: 'do this instead' });
		expect(state.items[2]).toMatchObject({ type: 'assistant', text: 'new answer' });
		expect(state.assistant?.id).toBe(state.items[2].id);
	});

	it('preserves the sender on each streamed response across a user steer', () => {
		let state = reduceChatState(initChatState(), { type: 'text_delta', delta: 'sent' });
		state = reduceChatState(state, {
			type: 'queue_popped',
			source: 'user',
			id: 'u',
			text: 'more'
		});
		for (const persona of ['souma', 'minako']) {
			state = reduceChatState(state, {
				type: 'queue_popped',
				source: 'handoff',
				id: `queue-${persona}`,
				handoff: {
					handoff_id: `ask-${persona}`,
					persona_id: persona,
					session_id: `chat-${persona}`,
					status: 'completed'
				}
			});
			state = reduceChatState(state, { type: 'text_delta', delta: 'answer' });
		}
		expect(
			state.items.filter((item) => item.type === 'assistant').map((item) => item.handoff)
		).toEqual([
			undefined,
			undefined,
			{
				id: 'received:ask-souma',
				personaId: 'souma',
				sessionId: 'chat-souma',
				status: 'completed'
			},
			{
				id: 'received:ask-minako',
				personaId: 'minako',
				sessionId: 'chat-minako',
				status: 'completed'
			}
		]);
	});

	it('opens a response bubble for a handoff pop without printing the reply', () => {
		let state = reduceChatState(initChatState(), { type: 'text_delta', delta: 'old answer' });
		state = reduceChatState(state, { type: 'queue_popped', source: 'handoff', id: 'q-2' });
		state = reduceChatState(state, { type: 'text_delta', delta: 'I got the note' });

		expect(state.items.map((item) => item.type)).toEqual(['assistant', 'assistant']);
		expect(state.items[1]).toMatchObject({ type: 'assistant', text: 'I got the note' });
		expect(JSON.stringify(state.items)).not.toContain('reply');
	});
});
