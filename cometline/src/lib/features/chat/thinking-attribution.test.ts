import { describe, expect, it } from 'vitest';
import {
	buildAssistantTimeline,
	buildThinkingAttribution,
	defaultActivityGroupExpanded,
	defaultThinkingExpanded,
	isTimelineEntryToggleDisabled,
	coalesceReasoningEntries,
	pinnedJobProposalToolIds,
	pinnedJobProposalsForAssistant,
	shouldGroupAssistantTimeline
} from './thinking-attribution';
import type { ChatItem } from '#lib/types.js';
import { handoffRepliesForAssistant } from './parse-handoff-reply.js';

describe('buildThinkingAttribution', () => {
	it.each([
		{ pending: true },
		{ error: 'failed' },
		{ output: 'not ready' },
		{ input: { title: 'missing html' } }
	])('keeps non-preview calls in the tool timeline: %j', (override) => {
		const items: ChatItem[] = [
			{ type: 'assistant', id: 'a', text: '' },
			{
				type: 'tool',
				id: 't',
				toolName: 'render_artifact',
				input: { title: 'Chart', html: '<p>Data</p>' },
				output: 'Preview ready',
				...override
			}
		];
		const block = buildThinkingAttribution(items).map.get('a');
		expect(block?.artifacts).toBeUndefined();
		expect(block?.tools).toEqual([items[1]]);
	});

	it('buffers memory from prior turns into the matching assistant block', () => {
		const items: ChatItem[] = [
			{ id: 'u1', type: 'user', text: 'first' },
			{
				id: 'm1',
				type: 'memory',
				memories: [
					{
						id: 'mem-1',
						kind: 'fact',
						bucket: 'semantic',
						content: 'alpha',
						similarity: 1,
						effective_weight: 1
					}
				]
			},
			{ id: 'a1', type: 'assistant', text: 'reply one' },
			{ id: 'u2', type: 'user', text: 'second' },
			{
				id: 'm2',
				type: 'memory',
				memories: [
					{
						id: 'mem-2',
						kind: 'fact',
						bucket: 'semantic',
						content: 'beta',
						similarity: 1,
						effective_weight: 1
					}
				]
			},
			{ id: 'a2', type: 'assistant', text: 'reply two' }
		];

		const { map, memoryIdsInBuffer } = buildThinkingAttribution(items);

		expect(memoryIdsInBuffer.has('m1')).toBe(true);
		expect(memoryIdsInBuffer.has('m2')).toBe(true);
		expect(map.get('a1')?.memories).toEqual([
			{
				id: 'mem-1',
				kind: 'fact',
				bucket: 'semantic',
				content: 'alpha',
				similarity: 1,
				effective_weight: 1
			}
		]);
		expect(map.get('a2')?.memories).toEqual([
			{
				id: 'mem-2',
				kind: 'fact',
				bucket: 'semantic',
				content: 'beta',
				similarity: 1,
				effective_weight: 1
			}
		]);
	});

	it('attaches memory injected after the assistant placeholder (live streaming order)', () => {
		const items: ChatItem[] = [
			{ id: 'u1', type: 'user', text: 'help me' },
			{ id: 'a1', type: 'assistant', text: '', pending: true },
			{
				id: 'm1',
				type: 'memory',
				memories: [
					{
						id: 'mem-1',
						kind: 'fact',
						bucket: 'semantic',
						content: 'alpha',
						similarity: 1,
						effective_weight: 1
					}
				]
			}
		];

		const { map, memoryIdsInBuffer } = buildThinkingAttribution(items);

		expect(memoryIdsInBuffer.has('m1')).toBe(true);
		expect(map.get('a1')?.memories).toEqual([
			{
				id: 'mem-1',
				kind: 'fact',
				bucket: 'semantic',
				content: 'alpha',
				similarity: 1,
				effective_weight: 1
			}
		]);
	});

	it('emits a memory timeline entry even when the assistant has no reasoning', () => {
		const items: ChatItem[] = [
			{ id: 'u1', type: 'user', text: 'remember this' },
			{
				id: 'm1',
				type: 'memory',
				memories: [
					{
						id: 'mem-1',
						kind: 'fact',
						bucket: 'semantic',
						content: 'alpha',
						similarity: 1,
						effective_weight: 1
					}
				]
			},
			{ id: 'a1', type: 'assistant', text: 'reply without reasoning' }
		];

		const attribution = buildThinkingAttribution(items);
		const timeline = buildAssistantTimeline('a1', items, attribution);

		expect(timeline.map((entry) => entry.kind)).toEqual(['memory']);
		if (timeline[0].kind === 'memory') {
			expect(timeline[0].memories).toEqual([
				{
					id: 'mem-1',
					kind: 'fact',
					bucket: 'semantic',
					content: 'alpha',
					similarity: 1,
					effective_weight: 1
				}
			]);
		}
	});

	it('leads the timeline with memory before reasoning when both exist', () => {
		const items: ChatItem[] = [
			{ id: 'u1', type: 'user', text: 'remember and think' },
			{
				id: 'm1',
				type: 'memory',
				memories: [
					{
						id: 'mem-1',
						kind: 'fact',
						bucket: 'semantic',
						content: 'alpha',
						similarity: 1,
						effective_weight: 1
					}
				]
			},
			{
				id: 'a1',
				type: 'assistant',
				text: 'done',
				reasoning: { segments: [{ text: 'thinking', pending: false }] }
			}
		];

		const attribution = buildThinkingAttribution(items);
		const timeline = buildAssistantTimeline('a1', items, attribution);

		expect(timeline.map((entry) => entry.kind)).toEqual(['memory', 'reasoning']);
	});

	it('does not buffer an orphan memory with no assistant in the turn', () => {
		const items: ChatItem[] = [
			{ id: 'u1', type: 'user', text: 'first' },
			{
				id: 'm1',
				type: 'memory',
				memories: [
					{
						id: 'mem-1',
						kind: 'fact',
						bucket: 'semantic',
						content: 'alpha',
						similarity: 1,
						effective_weight: 1
					}
				]
			},
			{ id: 'u2', type: 'user', text: 'second (no assistant followed m1)' },
			{ id: 'a1', type: 'assistant', text: 'reply two' }
		];

		const { memoryIdsInBuffer, map } = buildThinkingAttribution(items);

		expect(memoryIdsInBuffer.has('m1')).toBe(false);
		expect(map.get('a1')?.memories ?? []).toEqual([]);
	});

	it('buffers tools under the assistant in the same turn', () => {
		const items: ChatItem[] = [
			{ id: 'u1', type: 'user', text: 'run tool' },
			{ id: 'a1', type: 'assistant', text: '' },
			{
				id: 't1',
				type: 'tool',
				toolName: 'read_file',
				input: '{}',
				output: 'ok',
				pending: false
			},
			{ id: 'u2', type: 'user', text: 'next' },
			{ id: 'a2', type: 'assistant', text: 'done' }
		];

		const { map, toolIdsInBuffer } = buildThinkingAttribution(items);

		expect(toolIdsInBuffer.has('t1')).toBe(true);
		expect(map.get('a1')?.tools.map((tool) => tool.id)).toEqual(['t1']);
		expect(map.get('a2')?.tools ?? []).toEqual([]);
	});

	it('buffers turn-level errors under the active assistant', () => {
		const items: ChatItem[] = [
			{ id: 'u1', type: 'user', text: 'run tool' },
			{ id: 'a1', type: 'assistant', text: '' },
			{
				id: 't1',
				type: 'tool',
				toolName: 'read_file',
				input: '{}',
				error: 'interrupted',
				pending: false
			},
			{ id: 'e1', type: 'error', text: 'provider failed' },
			{ id: 'u2', type: 'user', text: 'next' }
		];

		const attribution = buildThinkingAttribution(items);
		const timeline = buildAssistantTimeline('a1', items, attribution);

		expect(attribution.errorIdsInBuffer.has('e1')).toBe(true);
		expect(timeline.map((entry) => entry.kind)).toEqual(['tool', 'error']);
		if (timeline[1].kind === 'error') {
			expect(timeline[1].error.text).toBe('provider failed');
		}
	});

	it('interleaves tools after the matching reasoning segment', () => {
		const items: ChatItem[] = [
			{ id: 'u1', type: 'user', text: 'run tool' },
			{
				id: 'a1',
				type: 'assistant',
				text: 'done',
				reasoning: {
					segments: [
						{ text: 'first thought', pending: false },
						{ text: 'second thought', pending: false }
					]
				}
			},
			{
				id: 't1',
				type: 'tool',
				toolName: 'read_file',
				input: {},
				output: 'ok',
				pending: false,
				afterSegment: 0
			},
			{
				id: 't2',
				type: 'tool',
				toolName: 'grep',
				input: {},
				error: 'not found',
				pending: false,
				afterSegment: 1
			}
		];

		const attribution = buildThinkingAttribution(items);
		const timeline = buildAssistantTimeline('a1', items, attribution);

		expect(timeline.map((entry) => entry.kind)).toEqual([
			'reasoning',
			'tool',
			'reasoning',
			'tool'
		]);
		if (timeline[0].kind === 'reasoning') {
			expect(timeline[0].text).toBe('first thought');
		}
		if (timeline[2].kind === 'reasoning') {
			expect(timeline[2].text).toBe('second thought');
		}
		if (timeline[1].kind === 'tool') {
			expect(timeline[1].tool.toolName).toBe('read_file');
		}
		if (timeline[3].kind === 'tool') {
			expect(timeline[3].tool.toolName).toBe('grep');
		}
	});

	it('resets pending memory at each user boundary', () => {
		const items: ChatItem[] = [
			{ id: 'u1', type: 'user', text: 'one' },
			{
				id: 'm1',
				type: 'memory',
				memories: [
					{
						id: 'mem-1',
						kind: 'fact',
						bucket: 'semantic',
						content: 'only turn one',
						similarity: 1,
						effective_weight: 1
					}
				]
			},
			{ id: 'a1', type: 'assistant', text: 'r1' },
			{ id: 'u2', type: 'user', text: 'two' },
			{ id: 'a2', type: 'assistant', text: 'r2' }
		];

		const { map } = buildThinkingAttribution(items);

		expect(map.get('a1')?.memories).toHaveLength(1);
		expect(map.get('a2')?.memories ?? []).toEqual([]);
	});

	it('buffers subagents under the assistant and places them after tools in the timeline', () => {
		const items: ChatItem[] = [
			{ id: 'u1', type: 'user', text: 'delegate this' },
			{
				id: 'a1',
				type: 'assistant',
				text: 'Here is the result.',
				reasoning: {
					segments: [{ text: 'planning delegation', pending: false }]
				}
			},
			{
				id: 't1',
				type: 'tool',
				toolName: 'delegate_coding_task',
				input: {},
				output: 'child-1',
				pending: false,
				afterSegment: 0
			},
			{
				id: 's1',
				type: 'subagent',
				childSessionId: 'child-1',
				purpose: 'Fix the bug',
				agentName: 'opencode',
				status: 'completed',
				progress: [],
				pending: false
			}
		];

		const attribution = buildThinkingAttribution(items);
		const timeline = buildAssistantTimeline('a1', items, attribution);

		expect(attribution.subagentIdsInBuffer.has('s1')).toBe(true);
		expect(timeline.map((entry) => entry.kind)).toEqual(['reasoning', 'tool', 'subagent']);
	});
});

describe('shouldGroupAssistantTimeline', () => {
	const assistantWithText: Extract<ChatItem, { type: 'assistant' }> = {
		id: 'a1',
		type: 'assistant',
		text: 'Here is the reply.'
	};
	const assistantNoText: Extract<ChatItem, { type: 'assistant' }> = {
		id: 'a1',
		type: 'assistant',
		text: ''
	};
	const reasoningEntry = {
		kind: 'reasoning' as const,
		segmentIndex: 0,
		text: 'planning',
		pending: false
	};
	const toolEntry = {
		kind: 'tool' as const,
		tool: {
			id: 't1',
			type: 'tool' as const,
			toolName: 'read_file',
			input: {},
			output: 'ok',
			pending: false
		}
	};

	it('does not group a single timeline entry while streaming (pending)', () => {
		const streaming: Extract<ChatItem, { type: 'assistant' }> = {
			...assistantNoText,
			pending: true
		};
		expect(shouldGroupAssistantTimeline(streaming, [reasoningEntry])).toBe(false);
	});

	it('groups a single timeline entry after the turn settles (abort or complete)', () => {
		const settled: Extract<ChatItem, { type: 'assistant' }> = {
			...assistantNoText,
			pending: false
		};
		expect(shouldGroupAssistantTimeline(settled, [reasoningEntry])).toBe(true);
		expect(shouldGroupAssistantTimeline(assistantNoText, [reasoningEntry])).toBe(true);
	});

	it('groups once the timeline has multiple entries, even without final text', () => {
		expect(shouldGroupAssistantTimeline(assistantNoText, [reasoningEntry, toolEntry])).toBe(
			true
		);
	});

	it('does not group when timeline is empty', () => {
		expect(shouldGroupAssistantTimeline(assistantWithText, [])).toBe(false);
	});

	it('groups when text exists and timeline has entries', () => {
		expect(shouldGroupAssistantTimeline(assistantWithText, [reasoningEntry])).toBe(true);
		expect(shouldGroupAssistantTimeline(assistantWithText, [reasoningEntry, toolEntry])).toBe(
			true
		);
	});

	it('groups refresh-like persisted data with all steps done', () => {
		const refreshedAssistant: Extract<ChatItem, { type: 'assistant' }> = {
			id: 'a1',
			type: 'assistant',
			text: 'Done.',
			reasoning: {
				segments: [
					{ text: 'first', pending: false },
					{ text: 'second', pending: false }
				]
			}
		};
		const timeline = [
			{ kind: 'reasoning' as const, segmentIndex: 0, text: 'first', pending: false },
			{ kind: 'reasoning' as const, segmentIndex: 1, text: 'second', pending: false },
			toolEntry
		];
		expect(shouldGroupAssistantTimeline(refreshedAssistant, timeline)).toBe(true);
	});
});

describe('handoff reply placement', () => {
	const tool = {
		id: 'tool',
		type: 'tool' as const,
		toolName: 'handoff_space',
		input: { to_persona_id: 'poteto', text: 'ping' },
		output: '{"session_id":"chat","status":"pending"}'
	};
	const sent = { id: 'sent', type: 'assistant' as const, text: 'sent' };
	const reply = { id: 'reply', type: 'assistant' as const, text: 'pong' };

	it('keeps the card on the sent bubble while waiting', () => {
		expect(handoffRepliesForAssistant([sent, tool], 'sent')).toEqual([
			{ id: 'tool', personaId: 'poteto', sessionId: 'chat' }
		]);
	});

	it('keeps the send on its own empty bubble even after a reply', () => {
		const items: ChatItem[] = [
			sent,
			{ id: 'gap', type: 'assistant', text: '' },
			tool,
			reply,
			{ id: 'u2', type: 'user', text: 'next' },
			{ id: 'later', type: 'assistant', text: 'later' }
		];
		expect(handoffRepliesForAssistant(items, 'sent')).toEqual([]);
		expect(handoffRepliesForAssistant(items, 'reply')).toEqual([]);
		expect(handoffRepliesForAssistant(items, 'gap')).toEqual([
			{ id: 'tool', personaId: 'poteto', sessionId: 'chat' }
		]);
		expect(handoffRepliesForAssistant(items, 'later')).toEqual([]);
	});
});

describe('handoff_space pinning', () => {
	it('leaves a usable reply in the assistant timeline for the chip under copy', () => {
		const handoff: Extract<ChatItem, { type: 'tool' }> = {
			id: 'handoff',
			type: 'tool',
			toolName: 'handoff_space',
			input: { to_persona_id: 'souma', text: 'Check the plan' },
			output: '{"session_id":"destination","status":"pending"}'
		};
		const items: ChatItem[] = [
			{ id: 'a1', type: 'assistant', text: 'I checked with Souma.' },
			handoff,
			{ ...handoff, id: 'pending', pending: true },
			{ ...handoff, id: 'failed', error: 'Handoff failed' },
			{ ...handoff, id: 'malformed', output: 'not JSON' }
		];
		expect(pinnedJobProposalsForAssistant('a1', items)).toEqual([]);
		expect(buildThinkingAttribution(items).toolIdsInBuffer).toEqual(
			new Set(['pending', 'failed', 'malformed'])
		);
	});
});

describe('propose_job pinning', () => {
	const proposeTool: Extract<ChatItem, { type: 'tool' }> = {
		id: 'pj1',
		type: 'tool',
		toolName: 'propose_job',
		input: { description: 'Fix auth' },
		output: '{"status":"awaiting_workspace","description":"Fix auth"}',
		pending: false
	};

	it('does not buffer completed propose_job', () => {
		const items: ChatItem[] = [
			{ id: 'u1', type: 'user', text: 'create a job' },
			{ id: 'a1', type: 'assistant', text: 'Please confirm below.' },
			proposeTool
		];
		const attribution = buildThinkingAttribution(items);
		expect(attribution.toolIdsInBuffer.has('pj1')).toBe(false);
	});

	it('does not group timeline when completed propose_job is present', () => {
		const assistant: Extract<ChatItem, { type: 'assistant' }> = {
			id: 'a1',
			type: 'assistant',
			text: 'Please confirm below.'
		};
		const timeline = [
			{
				kind: 'reasoning' as const,
				segmentIndex: 0,
				text: 'planning',
				pending: false
			},
			{ kind: 'tool' as const, tool: proposeTool }
		];
		expect(shouldGroupAssistantTimeline(assistant, timeline)).toBe(false);
	});
});

describe('pinnedJobProposalsForAssistant', () => {
	const proposeTool: Extract<ChatItem, { type: 'tool' }> = {
		id: 'pj1',
		type: 'tool',
		toolName: 'propose_job',
		input: { description: 'Fix auth' },
		output: '{"status":"awaiting_workspace","description":"Fix auth"}',
		pending: false
	};
	const otherTool: Extract<ChatItem, { type: 'tool' }> = {
		id: 'rf1',
		type: 'tool',
		toolName: 'read_file',
		input: { path: 'main.go' },
		output: 'package main',
		pending: false
	};

	it('collects consecutive pinned propose_job after assistant', () => {
		const items: ChatItem[] = [
			{ id: 'u1', type: 'user', text: 'create a job' },
			{ id: 'a1', type: 'assistant', text: 'Please confirm below.' },
			proposeTool
		];
		expect(pinnedJobProposalsForAssistant('a1', items)).toEqual([proposeTool]);
	});

	it('collects propose_job after standalone memory row on transcript reload', () => {
		const items: ChatItem[] = [
			{ id: 'a1', type: 'assistant', text: 'Please confirm below.' },
			{
				id: 'm1',
				type: 'memory',
				memories: [
					{
						id: 'mem-1',
						content: 'note',
						kind: 'fact',
						bucket: 'semantic',
						similarity: 1,
						effective_weight: 1
					}
				]
			},
			proposeTool
		];
		expect(pinnedJobProposalsForAssistant('a1', items)).toEqual([proposeTool]);
	});

	it('stops at next user or assistant', () => {
		const items: ChatItem[] = [
			{ id: 'a1', type: 'assistant', text: 'First' },
			proposeTool,
			{ id: 'u1', type: 'user', text: 'next' }
		];
		expect(pinnedJobProposalsForAssistant('a1', items)).toEqual([proposeTool]);

		const withNextAssistant: ChatItem[] = [
			{ id: 'a1', type: 'assistant', text: 'First' },
			proposeTool,
			{ id: 'a2', type: 'assistant', text: 'Second' }
		];
		expect(pinnedJobProposalsForAssistant('a1', withNextAssistant)).toEqual([proposeTool]);
	});

	it('stops before non-pinned tools', () => {
		const items: ChatItem[] = [
			{ id: 'a1', type: 'assistant', text: 'Check files first.' },
			otherTool,
			proposeTool
		];
		expect(pinnedJobProposalsForAssistant('a1', items)).toEqual([]);
	});

	it('pinnedJobProposalToolIds includes all embedded propose_job ids', () => {
		const pj2: Extract<ChatItem, { type: 'tool' }> = { ...proposeTool, id: 'pj2' };
		const pj3: Extract<ChatItem, { type: 'tool' }> = { ...proposeTool, id: 'pj3' };
		const items: ChatItem[] = [
			{ id: 'a1', type: 'assistant', text: 'One' },
			proposeTool,
			pj2,
			{ id: 'a2', type: 'assistant', text: 'Two' },
			pj3
		];
		const ids = pinnedJobProposalToolIds(items);
		expect(ids.has('pj1')).toBe(true);
		expect(ids.has('pj2')).toBe(true);
		expect(ids.has('pj3')).toBe(true);
		expect(ids.size).toBe(3);
	});
});

describe('defaultActivityGroupExpanded', () => {
	const assistant: Extract<ChatItem, { type: 'assistant' }> = {
		id: 'a1',
		type: 'assistant',
		text: 'Reply text'
	};

	it('opens the streaming turn and collapses a settled reply', () => {
		expect(defaultActivityGroupExpanded(assistant, 'a1', true)).toBe(true);
		expect(defaultActivityGroupExpanded(assistant, null, false)).toBe(false);
		expect(defaultActivityGroupExpanded(assistant, 'other', true)).toBe(false);
	});

	it('keeps a settled tool-only turn open', () => {
		const emptyAssistant: Extract<ChatItem, { type: 'assistant' }> = {
			id: 'a1',
			type: 'assistant',
			text: '  '
		};
		expect(defaultActivityGroupExpanded(emptyAssistant, 'a1', true)).toBe(true);
		expect(defaultActivityGroupExpanded(emptyAssistant, null, false)).toBe(true);
		expect(defaultActivityGroupExpanded(emptyAssistant, null, true)).toBe(true);
	});
});

describe('coalesceReasoningEntries', () => {
	it('joins truncated continuation thoughts into one block', () => {
		const merged = coalesceReasoningEntries([
			{ kind: 'reasoning', segmentIndex: 0, text: 'first' },
			{ kind: 'reasoning', segmentIndex: 1, text: 'second', pending: true },
			{ kind: 'reasoning', segmentIndex: 2, text: 'third' }
		]);
		expect(merged).toEqual([
			{ kind: 'reasoning', segmentIndex: 0, text: 'first\n\nsecond\n\nthird', pending: true }
		]);
	});
});

describe('defaultThinkingExpanded', () => {
	const assistant: Extract<ChatItem, { type: 'assistant' }> = {
		id: 'a1',
		type: 'assistant',
		text: ''
	};

	it('keeps every segment collapsed by default while the response is active', () => {
		expect(defaultThinkingExpanded(0, true, assistant, 'a1', true)).toBe(false);
		expect(defaultThinkingExpanded(0, false, assistant, 'a1', true)).toBe(false);
		expect(defaultThinkingExpanded(1, true, assistant, 'a1', true)).toBe(false);
	});

	it('keeps every segment collapsed once the final response is idle', () => {
		const done: Extract<ChatItem, { type: 'assistant' }> = {
			id: 'a1',
			type: 'assistant',
			text: 'Final answer.'
		};
		expect(defaultThinkingExpanded(0, false, done, null, false)).toBe(false);
		expect(defaultThinkingExpanded(0, true, done, null, false)).toBe(false);
	});
});

describe('isTimelineEntryToggleDisabled', () => {
	it('locks reasoning, tool, and running subagent rows until they settle', () => {
		expect(
			isTimelineEntryToggleDisabled({
				kind: 'reasoning',
				segmentIndex: 0,
				text: 'thinking',
				pending: true
			})
		).toBe(true);
		expect(
			isTimelineEntryToggleDisabled({
				kind: 'tool',
				tool: {
					id: 't1',
					type: 'tool',
					toolName: 'read',
					input: {},
					pending: true
				}
			})
		).toBe(true);
		expect(
			isTimelineEntryToggleDisabled({
				kind: 'subagent',
				subagent: {
					id: 's1',
					type: 'subagent',
					childSessionId: 'child',
					purpose: 'research',
					agentName: 'codex',
					status: 'running',
					progress: [],
					pending: true
				}
			})
		).toBe(true);
	});

	it('unlocks completed or failed rows', () => {
		expect(
			isTimelineEntryToggleDisabled({
				kind: 'reasoning',
				segmentIndex: 0,
				text: 'done',
				pending: false
			})
		).toBe(false);
		expect(
			isTimelineEntryToggleDisabled({
				kind: 'tool',
				tool: {
					id: 't1',
					type: 'tool',
					toolName: 'read',
					input: {},
					error: 'boom'
				}
			})
		).toBe(false);
	});
});
