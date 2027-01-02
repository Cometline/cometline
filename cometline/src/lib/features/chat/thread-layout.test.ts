import { describe, expect, it } from 'vitest';
import type { ChatItem } from '#lib/types.js';
import { itemsFromTranscript } from '#lib/stores/chat-transcript.js';
import {
	artifactTool,
	askTool,
	assistant,
	assistantLayout,
	assistantLayouts,
	failure,
	handoffTool,
	jobTool,
	memory,
	received,
	status,
	subagent,
	thoughts,
	tool,
	user
} from './chat-items.test-helper';
import {
	layoutThread,
	type AssistantLayout,
	type FirstTurnSlot,
	type LayoutRow,
	type ThreadLayout,
	type ThreadLayoutOptions,
	type TimelineEntry
} from './thread-layout';
import { groupThreadItemsIntoTurns } from './thread-turns';

function entryName(entry: TimelineEntry) {
	switch (entry.kind) {
		case 'reasoning':
			return `think:${entry.text}`;
		case 'memory':
			return entry.memory.id;
		case 'tool':
			return entry.tool.id;
		case 'subagent':
			return entry.subagent.id;
		case 'error':
			return entry.error.id;
	}
}

function describeAssistant(layout: AssistantLayout) {
	const parts = [layout.item.id];
	if (layout.timeline.length) {
		const names = layout.timeline.map(entryName).join(' ');
		parts.push(layout.grouped ? `[${names}]` : `(${names})`);
	}
	if (layout.artifacts.length) {
		parts.push(`preview:${layout.artifacts.map((a) => a.id).join(',')}`);
	}
	if (layout.pinned.length) parts.push(`pin:${layout.pinned.map((t) => t.id).join(',')}`);
	if (layout.handoffs.length) {
		parts.push(`chip:${layout.handoffs.map((c) => c.tool?.id ?? c.reply.id).join(',')}`);
	}
	if (layout.streaming) parts.push('live');
	return parts.join(' ');
}

function describeSlot(slot: FirstTurnSlot) {
	const flags = [slot.placeholder && 'placeholder', slot.hidden && 'hidden'].filter(Boolean);
	const body = slot.assistant ? describeAssistant(slot.assistant) : '';
	return `slot<${flags.join(' ')}>{${body}}`;
}

function describeRow(row: LayoutRow) {
	if (row.kind === 'handoff') return `chip-row:${row.id}`;
	const run = row.continuation ? '+' : '';
	if (row.kind === 'standalone') return `${run}row:${row.id}`;
	return `${run}${row.visible ? '' : '~'}${describeAssistant(row.assistant)}`;
}

/** One line per turn: `+` continues an avatar run, `~` is hidden, `[]` is grouped. */
function outline(items: ChatItem[], options?: ThreadLayoutOptions) {
	const layout = layoutThread(items, options);
	const lines = layout.leadingSlot ? [describeSlot(layout.leadingSlot)] : [];
	for (const turn of layout.turns) {
		const head = [turn.user ? turn.id : `(${turn.id})`];
		if (turn.slot) head.push(describeSlot(turn.slot));
		lines.push([...head, ...turn.rows.map(describeRow)].join(' | '));
	}
	return lines;
}

function placedItems(layout: ThreadLayout): ChatItem[] {
	const placed: ChatItem[] = [];
	for (const turn of layout.turns) {
		if (turn.user) placed.push(turn.user);
		for (const row of turn.rows) {
			if (row.kind === 'standalone') placed.push(row.item);
			else if (row.kind === 'handoff') placed.push(row.tool);
			else {
				const { item, timeline, artifacts, pinned, handoffs } = row.assistant;
				placed.push(item, ...artifacts.flatMap((a) => a.tools), ...pinned);
				for (const chip of handoffs) if (chip.tool) placed.push(chip.tool);
				for (const entry of timeline) {
					if (entry.kind === 'memory') placed.push(entry.memory);
					if (entry.kind === 'tool') placed.push(entry.tool);
					if (entry.kind === 'subagent') placed.push(entry.subagent);
					if (entry.kind === 'error') placed.push(entry.error);
				}
			}
		}
	}
	return placed;
}

function expectEachItemOnce(items: ChatItem[], options?: ThreadLayoutOptions) {
	const layout = layoutThread(items, options);
	const placed = placedItems(layout);
	expect(placed).toHaveLength(items.length);
	expect(new Set(placed)).toEqual(new Set(items));

	const shown = layout.turns.flatMap((turn) =>
		turn.rows.flatMap((row) => (row.kind === 'assistant' && row.visible ? [row.assistant] : []))
	);
	for (const slot of [layout.leadingSlot, ...layout.turns.map((turn) => turn.slot)]) {
		if (slot?.assistant) shown.push(slot.assistant);
	}
	expect(new Set(shown).size).toBe(shown.length);

	for (const turn of layout.turns) {
		for (const row of turn.rows) {
			if (row.kind !== 'assistant') continue;
			const { timeline, artifacts, pinned, handoffs } = row.assistant;
			if (
				!layout.holdingFirstTurn &&
				(timeline.length || artifacts.length || pinned.length || handoffs.length)
			) {
				expect(row.visible).toBe(true);
			}
			expect(new Set(timeline.map((entry) => entry.key)).size).toBe(timeline.length);
		}
	}
	expect(layout.turns.map((turn) => turn.id)).toEqual(
		groupThreadItemsIntoTurns(items).map((turn) => turn.id)
	);
}

const flying = {
	sessionStreaming: true,
	awaitingFirstAssistant: true,
	firstTurnHandoffPending: true
};
const landed = { sessionStreaming: true, awaitingFirstAssistant: true, firstTurnFlightDone: true };

describe('layoutThread', () => {
	it('returns an empty layout for no items', () => {
		expect(layoutThread([])).toEqual({
			turns: [],
			leadingSlot: null,
			holdingFirstTurn: false,
			streamingAssistantId: null,
			firstUserId: null,
			lastUserId: null,
			userMessageCount: 0,
			hasStandaloneMemory: false
		});
	});

	it('builds the full layout of a turn', () => {
		const u1 = user('u1');
		const m1 = memory('m1', 'alpha');
		const a1 = assistant('a1', 'done', { reasoning: thoughts('one') });
		const j1 = jobTool('j1');
		const h1 = handoffTool('h1');
		const t1 = tool('t1', { afterSegment: 0 });
		const s1 = status('s1');
		const t2 = tool('t2');

		expect(layoutThread([u1, m1, a1, j1, h1, t1, s1, t2])).toEqual({
			turns: [
				{
					id: 'u1',
					user: u1,
					followUp: false,
					latest: true,
					slot: null,
					rows: [
						{
							kind: 'assistant',
							id: 'a1',
							visible: true,
							continuation: false,
							avatarActive: false,
							assistant: {
								item: a1,
								ordinal: 1,
								timeline: [
									{
										kind: 'memory',
										key: 'memory',
										toggleDisabled: false,
										memory: m1
									},
									{
										kind: 'reasoning',
										key: 'reasoning-0',
										toggleDisabled: false,
										segmentIndex: 0,
										text: 'one',
										pending: false
									},
									{
										kind: 'tool',
										key: 'tool-t1',
										toggleDisabled: false,
										tool: t1
									}
								],
								grouped: true,
								groupExpandedByDefault: false,
								artifacts: [],
								pinned: [j1],
								handoffs: [
									{
										reply: { id: 'h1', personaId: 'kitty', sessionId: 'chat' },
										tool: h1
									}
								],
								streaming: false,
								hasText: true,
								showThinkingSpinner: false
							}
						},
						{ kind: 'standalone', id: 's1', continuation: false, item: s1 },
						{ kind: 'standalone', id: 't2', continuation: true, item: t2 }
					]
				}
			],
			leadingSlot: null,
			holdingFirstTurn: false,
			streamingAssistantId: null,
			firstUserId: 'u1',
			lastUserId: 'u1',
			userMessageCount: 1,
			hasStandaloneMemory: false
		});
	});

	it('marks follow-up and latest turns', () => {
		const layout = layoutThread([status('s0'), user('u1'), user('u2'), user('u3')]);
		expect(layout.turns.map((t) => [t.id, t.followUp, t.latest])).toEqual([
			['orphan:s0', false, false],
			['u1', false, false],
			['u2', true, false],
			['u3', true, true]
		]);
		expect(layout).toMatchObject({ firstUserId: 'u1', lastUserId: 'u3', userMessageCount: 3 });
	});
});

describe('timeline placement', () => {
	it('orders memory, interleaved reasoning, subagents, and errors', () => {
		expect(
			outline([
				user('u1'),
				memory('m1', 'a'),
				assistant('a1', 'done', { reasoning: thoughts('one', 'two', 'three') }),
				failure('e1'),
				subagent('s1'),
				tool('t1', { afterSegment: 0 }),
				tool('t2', { afterSegment: 2 }),
				tool('t3', { afterSegment: 2 })
			])
		).toEqual(['u1 | a1 [m1 think:one t1 think:two\n\nthree t2 t3 s1 e1]']);
	});

	it('places tools with a missing or out-of-range segment once', () => {
		expect(
			outline([
				assistant('a1', 'done', { reasoning: thoughts('one', 'two') }),
				tool('t1'),
				tool('t2', { afterSegment: 9 }),
				tool('t3', { afterSegment: -1 })
			])
		).toEqual(['(orphan:a1) | a1 [think:one t3 think:two t1 t2]']);
	});

	it('keeps the first segment index and any pending flag when merging reasoning', () => {
		const { timeline, grouped } = assistantLayout([
			assistant('a1', '', {
				pending: true,
				reasoning: { segments: [{ text: ' one ' }, { text: 'two', pending: true }] }
			})
		]);
		expect(grouped).toBe(true);
		expect(timeline).toEqual([
			{
				kind: 'reasoning',
				key: 'reasoning-0',
				toggleDisabled: true,
				segmentIndex: 0,
				text: 'one\n\ntwo',
				pending: true
			}
		]);
	});

	it('scopes memory to its own turn and adopts the latest non-empty one', () => {
		const items = [
			user('u1'),
			memory('m1', 'a'),
			user('u2'),
			memory('m2', 'b'),
			memory('m3', 'c'),
			assistant('a1'),
			user('u3'),
			assistant('a2'),
			memory('m4', 'd'),
			memory('m5', 'e'),
			memory('m6'),
			user('u4'),
			memory('m7'),
			assistant('a3')
		];
		expect(outline(items)).toEqual([
			'u1 | row:m1',
			'u2 | row:m2 | a1 [m3]',
			'u3 | a2 [m5] | row:m4 | row:m6',
			'u4 | row:m7 | a3'
		]);
		expect(layoutThread(items).hasStandaloneMemory).toBe(true);
		expect(layoutThread([assistant('a1'), memory('m1', 'a')]).hasStandaloneMemory).toBe(false);
	});

	it('leaves activity without a host in standalone rows', () => {
		expect(
			outline([
				tool('t0'),
				subagent('s0'),
				failure('e0'),
				user('u1'),
				assistant('a1'),
				tool('t1'),
				status('n1'),
				tool('t2'),
				subagent('s2'),
				failure('e2'),
				user('u2'),
				assistant('a2')
			])
		).toEqual([
			'(orphan:t0) | row:t0 | +row:s0 | row:e0',
			'u1 | a1 [t1] | row:n1 | +row:t2 | +row:s2 | row:e2',
			'u2 | a2'
		]);
	});

	it.each([
		{ name: 'empty', items: [assistant('a1')], grouped: false },
		{ name: 'settled single', items: [assistant('a1', ''), tool('t1')], grouped: true },
		{
			name: 'pending single',
			items: [assistant('a1', '', { pending: true }), tool('t1')],
			grouped: false
		},
		{
			name: 'pending single with text',
			items: [assistant('a1', 'hi', { pending: true }), tool('t1')],
			grouped: true
		},
		{
			name: 'pending pair',
			items: [assistant('a1', '', { pending: true }), tool('t1'), tool('t2')],
			grouped: true
		}
	])('groups a $name timeline: $grouped', ({ items, grouped }) => {
		expect(assistantLayout(items).grouped).toBe(grouped);
	});

	it('locks unsettled entries', () => {
		const { timeline } = assistantLayout([
			assistant('a1'),
			tool('t1', { pending: true }),
			tool('t2', { error: 'boom' }),
			subagent('s1', { status: 'running' }),
			subagent('s2', { status: 'pending' }),
			subagent('s3', { pending: true }),
			subagent('s4', { status: 'failed' }),
			failure('e1')
		]);
		expect(timeline.map((entry) => entry.toggleDisabled)).toEqual([
			true,
			false,
			true,
			true,
			true,
			false,
			false
		]);
	});
});

describe('pinned cards and handoff chips', () => {
	it('pins the leading run of proposals and open questions', () => {
		expect(
			outline([
				user('u1'),
				assistant('a1'),
				jobTool('j1'),
				memory('m1', 'a'),
				askTool('q1'),
				tool('t1'),
				jobTool('j2'),
				assistant('a2'),
				jobTool('j3'),
				user('u2'),
				jobTool('j4')
			])
		).toEqual(['u1 | a1 [m1 t1] pin:j1,q1 | +row:j2 | +a2 pin:j3', 'u2 | row:j4']);
	});

	it.each([subagent('x'), failure('x'), handoffTool('x'), artifactTool('x')])(
		'stops pinning after a $type item',
		(blocker) => {
			const layout = layoutThread([assistant('a1'), blocker, jobTool('j1')]);
			expect(layout.turns[0].rows.map((row) => row.id)).toEqual(['a1', 'j1']);
		}
	);

	it('keeps special tools inline when their state does not qualify', () => {
		expect(
			outline([
				assistant('a1'),
				jobTool('j1', { pending: true }),
				jobTool('j2', { error: 'x' }),
				askTool('q1', { pending: false }),
				handoffTool('h1', 'kitty', { pending: true }),
				handoffTool('h2', 'kitty', { error: 'x' }),
				handoffTool('h3', 'kitty', { output: 'nope' }),
				tool('d1', { toolName: 'update_todos' })
			])
		).toEqual(['(orphan:a1) | a1 [j1 j2 q1 h1 h2 h3 d1]']);
	});

	it('attaches chips to the nearest preceding reply', () => {
		expect(
			outline([
				user('u1'),
				assistant('a1', 'sent', { handoff: received('r1') }),
				tool('t1'),
				handoffTool('h1'),
				failure('e1'),
				handoffTool('h2'),
				assistant('a2', ''),
				handoffTool('h3'),
				assistant('a3', '', { handoff: received('r2') }),
				user('u2'),
				assistant('a4')
			])
		).toEqual([
			'u1 | a1 [t1 e1] chip:received:r1,h1,h2 | +a2 chip:h3 | +a3 chip:received:r2',
			'u2 | a4'
		]);
	});

	it('attaches chips across status rows and gives hostless chips their own row', () => {
		expect(
			outline([
				user('u1'),
				handoffTool('h1'),
				assistant('a1'),
				status('s1'),
				handoffTool('h2')
			])
		).toEqual(['u1 | chip-row:h1 | +a1 chip:h2 | row:s1']);
	});
});

describe('artifact previews', () => {
	it.each([
		{ pending: true },
		{ error: 'failed' },
		{ output: 'not ready' },
		{ input: { title: 'missing html' } }
	])('keeps non-preview calls in the tool timeline: %j', (override) => {
		const call = artifactTool('t', override);
		const layout = assistantLayout([assistant('a', ''), call]);
		expect(layout.artifacts).toEqual([]);
		expect(layout.timeline).toMatchObject([{ kind: 'tool', tool: call }]);
	});

	it('keeps a preview-only assistant visible without a duplicate tool row or fold', () => {
		const input = { title: 'Chart', html: '<p>Points</p>' };
		const items = itemsFromTranscript([
			{
				type: 'tool',
				tool_name: 'render_artifact',
				tool_input: input,
				tool_output: 'Preview ready'
			},
			{ type: 'user', text: 'next' },
			{ type: 'assistant', text: 'reply' }
		]);
		const layout = layoutThread(items);
		expect(layout.turns[0].rows).toHaveLength(1);
		expect(layout.turns[0].rows[0]).toMatchObject({
			kind: 'assistant',
			visible: true,
			assistant: {
				item: items[0],
				timeline: [],
				artifacts: [{ id: items[1].id, ...input, tools: [items[1]] }]
			}
		});
		expect(assistantLayouts(items)[1].artifacts).toEqual([]);
		expect(layoutThread(items, flying).turns[1].slot?.assistant?.item).toBe(items[0]);
	});

	it('shows one preview per call and leaves hostless calls as tool rows', () => {
		const first = artifactTool('p1', { toolId: 'c1' });
		const replay = artifactTool('p2', { toolId: 'c1' });
		const items = [
			user('u1'),
			artifactTool('p0'),
			assistant('a1', ''),
			first,
			replay,
			artifactTool('p3'),
			assistant('a2'),
			artifactTool('p4', { toolId: 'c1' }),
			status('s1'),
			artifactTool('p5')
		];
		expect(outline(items)).toEqual([
			'u1 | row:p0 | +a1 preview:c1,p3 | +a2 preview:c1 | row:s1 | +row:p5'
		]);
		expect(assistantLayout(items).artifacts[0].tools).toEqual([first, replay]);
		const before = layoutThread(items);
		expect(layoutThread([...items], {}, before)).toBe(before);
	});
});

describe('visibility and streaming', () => {
	it('hides empty replies and numbers every reply', () => {
		const items = [
			user('u1'),
			assistant('a1', ''),
			assistant('a2', '  '),
			assistant('a3', '', { images: [{ id: 'i', media_type: 'image/png' }] }),
			assistant('a4', '', { reasoning: thoughts('hm') })
		];
		expect(outline(items)).toEqual(['u1 | ~a1 | +a2 | +a3 | +a4 [think:hm]']);
		expect(assistantLayouts(items).map((layout) => layout.ordinal)).toEqual([1, 2, 3, 4]);
	});

	it('streams the last reply unless a user message ends the thread', () => {
		const live = { sessionStreaming: true };
		const items = [
			user('u1'),
			assistant('a1'),
			user('u2'),
			assistant('a2'),
			assistant('a3', '')
		];
		expect(outline(items, live)).toEqual(['u1 | a1', 'u2 | a2 | +a3 live']);
		const layout = layoutThread(items, live);
		expect(layout.streamingAssistantId).toBe('a3');
		expect(
			layout.turns.flatMap((t) => t.rows.map((r) => r.kind === 'assistant' && r.avatarActive))
		).toEqual([false, true, true]);
		expect(layoutThread([...items, user('u3')], live).streamingAssistantId).toBeNull();
		expect(layoutThread(items).streamingAssistantId).toBeNull();
	});

	it('opens activity for live or textless replies', () => {
		const flags = (text: string, sessionStreaming: boolean) => {
			const layout = assistantLayout([assistant('a1', text), tool('t1')], {
				sessionStreaming
			});
			return [layout.groupExpandedByDefault, layout.showThinkingSpinner];
		};
		expect(flags('hi', false)).toEqual([false, false]);
		expect(flags('hi', true)).toEqual([true, false]);
		expect(flags(' ', false)).toEqual([true, true]);
		expect(flags('', true)).toEqual([true, false]);
	});
});

describe('first-turn slot', () => {
	const waiting = [user('u1'), assistant('a1', '', { pending: true })];

	it('shows a placeholder before the first user message', () => {
		expect(outline([], flying)).toEqual(['slot<placeholder hidden>{}']);
		expect(outline([status('s0')], landed)).toEqual([
			'slot<placeholder>{}',
			'(orphan:s0) | row:s0'
		]);
		expect(outline([assistant('a1')], landed)).toEqual([
			'slot<placeholder>{}',
			'(orphan:a1) | a1 live'
		]);
		expect(layoutThread([], flying).holdingFirstTurn).toBe(false);
	});

	it('holds replies in the slot during the flight', () => {
		expect(outline(waiting, flying)).toEqual(['u1 | slot<placeholder hidden>{} | ~a1 live']);
		expect(outline([user('u1'), assistant('a1'), assistant('a2')], flying)).toEqual([
			'u1 | slot<hidden>{a1} | ~a1 | +~a2 live'
		]);
		expect(outline([user('u1'), assistant('a1')], { awaitingFirstAssistant: true })).toEqual([
			'u1 | slot<>{a1} | ~a1'
		]);
		expect(outline([user('u1')], { firstTurnHandoffPending: true })).toEqual([
			'u1 | slot<placeholder hidden>{}'
		]);
	});

	it('waits in the slot until a reply has content', () => {
		expect(outline(waiting, landed)).toEqual(['u1 | slot<placeholder>{} | ~a1 live']);
		expect(layoutThread(waiting, landed).holdingFirstTurn).toBe(true);
		expect(outline([user('u1'), assistant('a1', ' ')], landed)).toEqual([
			'u1 | slot<placeholder>{} | ~a1 live'
		]);
	});

	it.each([
		['text', [assistant('a1')]],
		['reasoning', [assistant('a1', '', { reasoning: thoughts('hm') })]],
		['a tool', [assistant('a1', ''), tool('t1')]],
		['an artifact preview', [assistant('a1', ''), artifactTool('p1')]],
		['a pinned card', [assistant('a1', ''), askTool('q1')]],
		['a sent handoff', [assistant('a1', ''), handoffTool('h1')]],
		['a received handoff', [assistant('a1', '', { handoff: received('r1') })]]
	])('releases the slot for a reply with %s', (_name, reply) => {
		const layout = layoutThread([user('u1'), ...reply], landed);
		expect(layout.holdingFirstTurn).toBe(false);
		expect(layout.turns[0].slot).toBeNull();
		expect(layout.turns[0].rows[0]).toMatchObject({ kind: 'assistant', visible: true });
	});

	it('only puts the slot in the first turn', () => {
		expect(outline([user('u1'), user('u2')], landed)).toEqual([
			'u1 | slot<placeholder>{}',
			'u2'
		]);
	});
});

describe('exactly-once placement', () => {
	const makers: ((id: string, n: number) => ChatItem)[] = [
		(id) => user(id),
		(id) => assistant(id),
		(id) => assistant(id, ''),
		(id) => assistant(id, ' ', { pending: true }),
		(id) => assistant(id, '', { reasoning: thoughts('a', 'b') }),
		(id) => assistant(id, '', { handoff: received(id) }),
		(id, n) => tool(id, { afterSegment: n % 4 === 3 ? undefined : (n % 4) - 1 + (n % 2) * 2 }),
		(id) => jobTool(id),
		(id) => askTool(id),
		(id, n) => artifactTool(id, { toolId: `call${n % 2}` }),
		(id) => handoffTool(id),
		(id) => memory(id, 'm'),
		(id) => memory(id),
		(id) => subagent(id),
		(id) => failure(id),
		(id) => status(id)
	];

	it('places each item once for every ordered triple', () => {
		const pick = [0, 2, 6, 7, 9, 10, 12, 13, 14].map((i) => makers[i]);
		for (const a of pick) {
			for (const b of pick) {
				for (const c of pick) {
					const items = [a('a', 0), b('b', 1), c('c', 2)];
					const placed = placedItems(layoutThread(items));
					if (placed.length !== 3 || new Set(placed).size !== 3)
						expectEachItemOnce(items);
				}
			}
		}
	});

	it('places each item once across generated threads and flight states', () => {
		let seed = 7;
		const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) >>> 8;
		for (let round = 0; round < 60; round++) {
			const items = Array.from({ length: 24 }, (_, i) =>
				makers[next() % makers.length](`i${i}`, next())
			);
			for (const options of [{}, { sessionStreaming: true }, flying, landed]) {
				expectEachItemOnce(items, options);
			}
		}
	});
});

describe('identity across recomputation', () => {
	const settled = [
		user('u1'),
		assistant('a1', 'done', { reasoning: thoughts('one', 'two') }),
		jobTool('j1'),
		handoffTool('h1'),
		status('s1')
	];
	const live = [user('u2'), assistant('a2', 'par'), tool('t1')];
	const options = { sessionStreaming: true };

	it('returns the same layout for the same input', () => {
		const items = [...settled, ...live];
		const first = layoutThread(items, options);
		expect(layoutThread([...items], options, first)).toBe(first);
		const held = layoutThread(items, flying);
		expect(layoutThread([...items], flying, held)).toBe(held);
	});

	it('keeps settled turns and untouched entries while streaming', () => {
		const first = layoutThread([...settled, ...live], options);
		const second = layoutThread(
			[...settled, live[0], assistant('a2', 'partial'), live[2]],
			options,
			first
		);
		expect(second.turns[0]).toBe(first.turns[0]);
		expect(second.turns[1]).not.toBe(first.turns[1]);
		const before = first.turns[1].rows[0];
		const after = second.turns[1].rows[0];
		if (before.kind !== 'assistant' || after.kind !== 'assistant') throw new Error('row');
		expect(after.assistant.item.text).toBe('partial');
		expect(after.assistant.timeline).toBe(before.assistant.timeline);
	});

	it('keeps rows when older history is prepended', () => {
		const items = [user('u2'), status('s2'), tool('t2')];
		const first = layoutThread(items);
		const second = layoutThread([...settled, ...items], {}, first);
		expect(second.turns[1].rows).toBe(first.turns[0].rows);
		expect(second.turns[1].followUp).toBe(true);
	});

	it('matches a fresh layout after any change', () => {
		const first = layoutThread([...settled, ...live], options);
		const changed = [...settled, ...live, handoffTool('h2'), memory('m1', 'x')];
		expect(layoutThread(changed, {}, first)).toEqual(layoutThread(changed));
		expect(layoutThread(changed, flying, first)).toEqual(layoutThread(changed, flying));
	});
});
