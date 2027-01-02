import type { ChatItem } from '#lib/types.js';
import type { HandoffReply } from './parse-handoff-reply';
import { getReasoningSegments } from './reasoning';
import { recognizeTool, type InlinePreview, type ToolChatItem } from './special-tools';

type Item<T extends ChatItem['type']> = Extract<ChatItem, { type: T }>;
type AssistantItem = Item<'assistant'>;
type MemoryItem = Item<'memory'>;

export type TimelineEntry = { key: string; toggleDisabled: boolean } & (
	| { kind: 'reasoning'; segmentIndex: number; text: string; pending: boolean }
	| { kind: 'memory'; memory: MemoryItem }
	| { kind: 'tool'; tool: ToolChatItem }
	| { kind: 'subagent'; subagent: Item<'subagent'> }
	| { kind: 'error'; error: Item<'error'> }
);

export interface HandoffChip {
	reply: HandoffReply;
	/** The call that sent this handoff, or null when the handoff opened the reply. */
	tool: ToolChatItem | null;
}

type UserItem = Item<'user'>;
type StandaloneItem = Exclude<ChatItem, UserItem | AssistantItem>;

export interface ArtifactPreview extends InlinePreview {
	/** The first call for this preview, followed by any replays of the same call. */
	tools: ToolChatItem[];
}

export interface AssistantLayout {
	item: AssistantItem;
	/** 1-based position among all assistant items, hidden ones included. */
	ordinal: number;
	timeline: TimelineEntry[];
	grouped: boolean;
	groupExpandedByDefault: boolean;
	artifacts: ArtifactPreview[];
	pinned: ToolChatItem[];
	handoffs: HandoffChip[];
	streaming: boolean;
	hasText: boolean;
	showThinkingSpinner: boolean;
}

export interface AssistantRow {
	kind: 'assistant';
	id: string;
	visible: boolean;
	continuation: boolean;
	avatarActive: boolean;
	assistant: AssistantLayout;
}

export interface StandaloneRow {
	kind: 'standalone';
	id: string;
	continuation: boolean;
	item: StandaloneItem;
}

/** A sent handoff that has no reply to attach to. */
export interface HandoffRow {
	kind: 'handoff';
	id: string;
	tool: ToolChatItem;
	reply: HandoffReply;
}

export type LayoutRow = AssistantRow | StandaloneRow | HandoffRow;

export interface FirstTurnSlot {
	assistant: AssistantLayout | null;
	placeholder: boolean;
	hidden: boolean;
	streaming: boolean;
}

export interface LayoutTurn {
	/** Same id and position as the matching ThreadTurn. */
	id: string;
	user: UserItem | null;
	followUp: boolean;
	latest: boolean;
	slot: FirstTurnSlot | null;
	rows: LayoutRow[];
}

export interface ThreadLayout {
	turns: LayoutTurn[];
	/** Shown above the turns until the first user message exists. */
	leadingSlot: FirstTurnSlot | null;
	/** True while the first turn's slot stands in for the assistant rows. */
	holdingFirstTurn: boolean;
	streamingAssistantId: string | null;
	firstUserId: string | null;
	lastUserId: string | null;
	userMessageCount: number;
	hasStandaloneMemory: boolean;
}

export interface ThreadLayoutOptions {
	sessionStreaming?: boolean;
	awaitingFirstAssistant?: boolean;
	firstTurnFlightDone?: boolean;
	firstTurnHandoffPending?: boolean;
}

interface Host {
	item: AssistantItem;
	ordinal: number;
	memory: MemoryItem | null;
	tools: ToolChatItem[];
	subagents: Item<'subagent'>[];
	errors: Item<'error'>[];
	artifacts: Map<string, ArtifactPreview>;
	pinned: ToolChatItem[];
	handoffs: HandoffChip[];
	acceptsPinned: boolean;
}

type DraftRow = { kind: 'host'; host: Host; continuation: boolean } | StandaloneRow | HandoffRow;

interface DraftTurn {
	id: string;
	user: UserItem | null;
	rows: DraftRow[];
}

/**
 * Places every item exactly once: in an assistant timeline, as an artifact
 * preview, a pinned card, or a handoff chip, or in a row of its own. Entries that match `previous`
 * keep their object identity.
 */
export function layoutThread(
	items: readonly ChatItem[],
	options: ThreadLayoutOptions = {},
	previous: ThreadLayout | null = null
): ThreadLayout {
	const {
		sessionStreaming = false,
		awaitingFirstAssistant = false,
		firstTurnFlightDone = false,
		firstTurnHandoffPending = false
	} = options;
	const { turns, hosts } = assignItems(items);

	let firstUserId: string | null = null;
	let lastUserId: string | null = null;
	let userMessageCount = 0;
	for (const turn of turns) {
		if (!turn.user) continue;
		firstUserId ??= turn.user.id;
		lastUserId = turn.user.id;
		userMessageCount++;
	}

	const streamingHost =
		sessionStreaming && items.at(-1)?.type !== 'user' ? (hosts.at(-1) ?? null) : null;

	const priorTurns = new Map<string, LayoutTurn>();
	const priorRows = new Map<string, LayoutRow>();
	for (const turn of previous?.turns ?? []) {
		priorTurns.set(turn.id, turn);
		for (const row of turn.rows) priorRows.set(row.id, row);
	}

	const layouts = new Map<Host, AssistantLayout>();
	let firstReply: AssistantLayout | null = null;
	for (const host of hosts) {
		const prior = priorRows.get(host.item.id);
		const layout = layoutAssistant(
			host,
			host === streamingHost,
			prior?.kind === 'assistant' ? prior.assistant : undefined
		);
		layouts.set(host, layout);
		if (!firstReply && hasContent(layout)) firstReply = layout;
	}

	const holdingFirstTurn =
		firstUserId !== null &&
		(firstTurnHandoffPending ||
			(awaitingFirstAssistant && (!firstTurnFlightDone || !firstReply)));
	const slot: FirstTurnSlot | null = holdingFirstTurn
		? {
				assistant: firstReply,
				placeholder: !firstReply,
				hidden: firstTurnHandoffPending,
				streaming: sessionStreaming
			}
		: null;
	const leadingSlot: FirstTurnSlot | null =
		firstUserId === null && awaitingFirstAssistant
			? {
					assistant: null,
					placeholder: true,
					hidden: firstTurnHandoffPending,
					streaming: sessionStreaming
				}
			: null;

	let hasStandaloneMemory = false;
	const layoutTurns = turns.map((turn) => {
		const prior = priorTurns.get(turn.id);
		const isFirst = turn.user !== null && turn.user.id === firstUserId;
		const latest = turn.user !== null && turn.user.id === lastUserId;
		const rows = turn.rows.map((row): LayoutRow => {
			if (row.kind === 'host') {
				const assistant = layouts.get(row.host)!;
				return reuse<AssistantRow>(priorRows.get(assistant.item.id), {
					kind: 'assistant',
					id: assistant.item.id,
					visible:
						!holdingFirstTurn &&
						(assistant.streaming ||
							Boolean(assistant.item.text) ||
							hasContent(assistant)),
					continuation: row.continuation,
					avatarActive: sessionStreaming && latest,
					assistant
				});
			}
			const priorRow = priorRows.get(row.id);
			if (row.kind === 'handoff') {
				return priorRow?.kind === 'handoff' && priorRow.tool === row.tool ? priorRow : row;
			}
			if (row.item.type === 'memory') hasStandaloneMemory = true;
			return reuse(priorRow, row);
		});
		return reuse<LayoutTurn>(prior, {
			id: turn.id,
			user: turn.user,
			followUp: turn.user !== null && !isFirst,
			latest,
			slot: isFirst ? reuseSlot(prior?.slot, slot) : null,
			rows: reuseList(prior?.rows, rows)
		});
	});

	return reuse<ThreadLayout>(previous ?? undefined, {
		turns: reuseList(previous?.turns, layoutTurns),
		leadingSlot: reuseSlot(previous?.leadingSlot, leadingSlot),
		holdingFirstTurn,
		streamingAssistantId: streamingHost?.item.id ?? null,
		firstUserId,
		lastUserId,
		userMessageCount,
		hasStandaloneMemory
	});
}

function assignItems(items: readonly ChatItem[]) {
	const turns: DraftTurn[] = [];
	const hosts: Host[] = [];
	let turn: DraftTurn | null = null;
	let host: Host | null = null;
	// Handoff chips stay with the turn's latest reply even across a status row.
	let chipHost: Host | null = null;
	let waitingMemory: MemoryItem | null = null;
	let inAssistantRun = false;

	const standalone = (item: StandaloneItem, continuation = false) => {
		turn!.rows.push({ kind: 'standalone', id: item.id, continuation, item });
	};

	for (const item of items) {
		if (item.type === 'user') {
			turn = { id: item.id, user: item, rows: [] };
			turns.push(turn);
			host = chipHost = null;
			waitingMemory = null;
			inAssistantRun = false;
			continue;
		}
		if (!turn) {
			turn = { id: `orphan:${item.id}`, user: null, rows: [] };
			turns.push(turn);
		}
		const continuation = inAssistantRun;
		if (item.type === 'assistant' || item.type === 'tool' || item.type === 'subagent') {
			inAssistantRun = true;
		}

		switch (item.type) {
			case 'status':
				host = null;
				waitingMemory = null;
				standalone(item);
				break;
			case 'assistant':
				host = {
					item,
					ordinal: hosts.length + 1,
					memory: waitingMemory,
					tools: [],
					subagents: [],
					errors: [],
					artifacts: new Map(),
					pinned: [],
					handoffs: item.handoff ? [{ reply: item.handoff, tool: null }] : [],
					acceptsPinned: true
				};
				chipHost = host;
				waitingMemory = null;
				hosts.push(host);
				turn.rows.push({ kind: 'host', host, continuation });
				break;
			case 'memory':
				// Every memory keeps a draft row; the one a reply adopts is dropped later.
				standalone(item);
				if (item.memories.length === 0) break;
				if (host) host.memory = item;
				else waitingMemory = item;
				break;
			case 'tool': {
				const special = recognizeTool(item);
				if (special?.placement === 'chip') {
					if (chipHost) {
						chipHost.handoffs.push({ reply: special.reply, tool: item });
						chipHost.acceptsPinned = false;
					} else {
						turn.rows.push({
							kind: 'handoff',
							id: item.id,
							tool: item,
							reply: special.reply
						});
					}
				} else if (special?.placement === 'pinned') {
					if (host?.acceptsPinned) host.pinned.push(item);
					else standalone(item, continuation);
				} else if (special?.placement === 'preview' && host) {
					const shown = host.artifacts.get(special.preview.id);
					if (shown) shown.tools.push(item);
					else
						host.artifacts.set(special.preview.id, {
							...special.preview,
							tools: [item]
						});
					host.acceptsPinned = false;
				} else if (host) {
					host.tools.push(item);
					host.acceptsPinned = false;
				} else {
					standalone(item, continuation);
				}
				break;
			}
			case 'subagent':
				if (host) {
					host.subagents.push(item);
					host.acceptsPinned = false;
				} else {
					standalone(item, continuation);
				}
				break;
			case 'error':
				if (host) {
					host.errors.push(item);
					host.acceptsPinned = false;
				} else {
					standalone(item);
				}
				break;
		}
	}

	const adopted = new Set<ChatItem>();
	for (const { memory } of hosts) if (memory) adopted.add(memory);
	if (adopted.size > 0) {
		for (const draft of turns) {
			draft.rows = draft.rows.filter(
				(row) => row.kind !== 'standalone' || !adopted.has(row.item)
			);
		}
	}
	return { turns, hosts };
}

function hasContent(layout: AssistantLayout) {
	return (
		layout.hasText ||
		(layout.item.images?.length ?? 0) > 0 ||
		layout.timeline.length > 0 ||
		layout.artifacts.length > 0 ||
		layout.pinned.length > 0 ||
		layout.handoffs.length > 0
	);
}

function layoutAssistant(
	host: Host,
	streaming: boolean,
	prior: AssistantLayout | undefined
): AssistantLayout {
	const { item } = host;
	const hasText = Boolean(item.text?.trim());
	const { timeline, grouped } = buildTimeline(host, hasText);
	return reuse<AssistantLayout>(prior, {
		item,
		ordinal: host.ordinal,
		timeline: reuseList(
			prior?.timeline,
			prior ? timeline.map((entry, i) => reuse(prior.timeline[i], entry)) : timeline
		),
		grouped,
		groupExpandedByDefault: streaming || !hasText,
		artifacts: reuseList(
			prior?.artifacts,
			[...host.artifacts.values()].map((artifact, i) => {
				const before = prior?.artifacts[i];
				return reuse(before, {
					...artifact,
					tools: reuseList(before?.tools, artifact.tools)
				});
			})
		),
		pinned: reuseList(prior?.pinned, host.pinned),
		handoffs: reuseList(
			prior?.handoffs,
			prior
				? host.handoffs.map((chip, i) => {
						const before = prior.handoffs[i];
						if (!before || before.tool !== chip.tool) return chip;
						return chip.tool || before.reply === chip.reply ? before : chip;
					})
				: host.handoffs
		),
		streaming,
		hasText,
		showThinkingSpinner: !streaming && !hasText && !item.images?.length
	});
}

function buildTimeline(host: Host, hasText: boolean) {
	const entries: TimelineEntry[] = [];
	if (host.memory) {
		entries.push({ kind: 'memory', key: 'memory', toggleDisabled: false, memory: host.memory });
	}

	const segments = getReasoningSegments(host.item.reasoning);
	if (segments.length === 0) {
		for (const tool of host.tools) entries.push(toolEntry(tool));
	} else {
		const last = segments.length - 1;
		const buckets: ToolChatItem[][] = segments.map(() => []);
		for (const tool of host.tools) {
			const at = tool.afterSegment;
			const index =
				at !== undefined && Number.isInteger(at) ? Math.min(Math.max(at, 0), last) : last;
			buckets[index].push(tool);
		}
		segments.forEach((segment, segmentIndex) => {
			const pending = segment.pending === true;
			entries.push({
				kind: 'reasoning',
				key: `reasoning-${segmentIndex}`,
				toggleDisabled: pending,
				segmentIndex,
				text: segment.text,
				pending
			});
			for (const tool of buckets[segmentIndex]) entries.push(toolEntry(tool));
		});
	}
	for (const subagent of host.subagents) {
		entries.push({
			kind: 'subagent',
			key: `subagent-${subagent.id}`,
			toggleDisabled:
				subagent.pending === true ||
				subagent.status === 'running' ||
				subagent.status === 'pending',
			subagent
		});
	}
	for (const error of host.errors) {
		entries.push({ kind: 'error', key: `error-${error.id}`, toggleDisabled: false, error });
	}

	const grouped =
		entries.length >= 2 || (entries.length === 1 && (!host.item.pending || hasText));
	return { timeline: grouped ? mergeReasoning(entries) : entries, grouped };
}

function toolEntry(tool: ToolChatItem): TimelineEntry {
	return { kind: 'tool', key: `tool-${tool.id}`, toggleDisabled: tool.pending === true, tool };
}

function mergeReasoning(entries: TimelineEntry[]): TimelineEntry[] {
	const merged: TimelineEntry[] = [];
	for (const entry of entries) {
		const prev = merged.at(-1);
		if (entry.kind === 'reasoning' && prev?.kind === 'reasoning') {
			const pending = prev.pending || entry.pending;
			merged[merged.length - 1] = {
				...prev,
				text: [prev.text.trim(), entry.text.trim()].filter(Boolean).join('\n\n'),
				pending,
				toggleDisabled: pending
			};
		} else {
			merged.push(entry);
		}
	}
	return merged;
}

function reuse<T extends object>(prior: object | undefined, next: T): T {
	if (!prior) return next;
	const before = prior as Record<string, unknown>;
	for (const key in next) {
		if (before[key] !== next[key]) return next;
	}
	return prior as T;
}

function reuseList<T>(prior: T[] | undefined, next: T[]): T[] {
	if (!prior || prior.length !== next.length) return next;
	for (let i = 0; i < next.length; i++) {
		if (prior[i] !== next[i]) return next;
	}
	return prior;
}

function reuseSlot(prior: FirstTurnSlot | null | undefined, next: FirstTurnSlot | null) {
	return next ? reuse(prior ?? undefined, next) : null;
}
