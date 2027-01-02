import type { ChatItem } from '#lib/types.js';
import { parseHandoffReply } from './parse-handoff-reply';
import { getReasoningSegments } from './reasoning';

export type InjectedMemory = Extract<ChatItem, { type: 'memory' }>['memories'][number];
export type ToolChatItem = Extract<ChatItem, { type: 'tool' }>;
export type SubagentChatItem = Extract<ChatItem, { type: 'subagent' }>;
export type AssistantItem = Extract<ChatItem, { type: 'assistant' }>;
export type ErrorChatItem = Extract<ChatItem, { type: 'error' }>;

type InlinePreview = { id: string; title: string; html: string };

export type ThinkingBlock = {
	artifacts?: InlinePreview[];
	reasoning?: { text: string; pending?: boolean };
	tools: ToolChatItem[];
	subagents: SubagentChatItem[];
	errors: ErrorChatItem[];
	memories: InjectedMemory[];
};

export type TimelineEntry =
	| {
			kind: 'reasoning';
			segmentIndex: number;
			text: string;
			pending?: boolean;
	  }
	| { kind: 'memory'; memories: InjectedMemory[] }
	| { kind: 'tool'; tool: ToolChatItem }
	| { kind: 'subagent'; subagent: SubagentChatItem }
	| { kind: 'error'; error: ErrorChatItem };

export type ThinkingAttribution = {
	map: Map<string, ThinkingBlock>;
	toolIdsInBuffer: Set<string>;
	subagentIdsInBuffer: Set<string>;
	memoryIdsInBuffer: Set<string>;
	errorIdsInBuffer: Set<string>;
};

function inlinePreview(tool: ToolChatItem): InlinePreview | undefined {
	if (
		tool.toolName !== 'render_artifact' ||
		tool.pending ||
		tool.error ||
		tool.output !== 'Preview ready'
	)
		return;
	const { input } = tool;
	if (!input || typeof input !== 'object' || !('title' in input) || !('html' in input)) return;
	const { title, html } = input;
	if (typeof title !== 'string' || typeof html !== 'string') return;
	return { id: tool.toolId || tool.id, title, html };
}

export function isPinnedJobProposalTool(item: ToolChatItem): boolean {
	return item.toolName === 'propose_job' && !item.pending && !item.error;
}

export function isPinnedAskUserTool(item: ToolChatItem): boolean {
	return item.toolName === 'ask_user' && Boolean(item.pending) && !item.error;
}

function isPinnedTool(item: ToolChatItem): boolean {
	return isPinnedJobProposalTool(item) || isPinnedAskUserTool(item);
}

function stopsPinnedJobScan(item: ChatItem): boolean {
	return (
		item.type === 'user' ||
		item.type === 'assistant' ||
		item.type === 'status' ||
		item.type === 'error'
	);
}

export function pinnedJobProposalsForAssistant(
	assistantId: string,
	items: readonly ChatItem[]
): ToolChatItem[] {
	const start = items.findIndex(
		(item): item is AssistantItem => item.type === 'assistant' && item.id === assistantId
	);
	if (start === -1) return [];

	const pinned: ToolChatItem[] = [];
	for (let i = start + 1; i < items.length; i++) {
		const item = items[i];
		if (stopsPinnedJobScan(item)) break;
		if (item.type === 'memory') continue;
		if (item.type === 'tool' && isPinnedTool(item)) {
			pinned.push(item);
			continue;
		}
		if (item.type === 'tool' || item.type === 'subagent') break;
	}
	return pinned;
}

export function pinnedJobProposalToolIds(items: readonly ChatItem[]): Set<string> {
	const ids = new Set<string>();
	for (let i = 0; i < items.length; i++) {
		const item = items[i];
		if (item.type !== 'assistant') continue;
		for (const tool of pinnedJobProposalsForAssistant(item.id, items)) {
			ids.add(tool.id);
		}
	}
	return ids;
}

export function buildThinkingAttribution(items: readonly ChatItem[]): ThinkingAttribution {
	const map = new Map<string, ThinkingBlock>();
	const toolIdsInBuffer = new Set<string>();
	const subagentIdsInBuffer = new Set<string>();
	const memoryIdsInBuffer = new Set<string>();
	const errorIdsInBuffer = new Set<string>();
	let currentAssistantId: string | null = null;
	let pendingMemories: InjectedMemory[] = [];
	let pendingMemoryId: string | null = null;

	for (let index = 0; index < items.length; index++) {
		const item = items[index];
		if (item.type === 'user' || item.type === 'status') {
			currentAssistantId = null;
			pendingMemories = [];
			pendingMemoryId = null;
			continue;
		}
		if (item.type === 'memory') {
			if (currentAssistantId) {
				const block = map.get(currentAssistantId);
				if (block) {
					block.memories = item.memories;
					memoryIdsInBuffer.add(item.id);
					continue;
				}
			}
			pendingMemories = item.memories;
			pendingMemoryId = item.id;
			continue;
		}
		if (item.type === 'assistant') {
			currentAssistantId = item.id;
			const segments = getReasoningSegments(item.reasoning);
			const firstSegment = segments[0];
			const existing = map.get(item.id);
			if (!existing) {
				map.set(item.id, {
					reasoning: firstSegment
						? { text: firstSegment.text, pending: firstSegment.pending }
						: undefined,
					tools: [],
					subagents: [],
					errors: [],
					memories: pendingMemories
				});
			} else {
				if (firstSegment && !existing.reasoning) {
					existing.reasoning = {
						text: firstSegment.text,
						pending: firstSegment.pending
					};
				}
				if (pendingMemories.length > 0) {
					existing.memories = pendingMemories;
				}
			}
			if (pendingMemoryId && pendingMemories.length > 0) {
				memoryIdsInBuffer.add(pendingMemoryId);
			}
			pendingMemories = [];
			pendingMemoryId = null;
		} else if (item.type === 'tool' && currentAssistantId) {
			if (isPinnedTool(item) || parseHandoffReply(item)) {
				continue;
			}
			const block = map.get(currentAssistantId);
			if (block) {
				const preview = inlinePreview(item);
				if (preview) {
					const artifacts = (block.artifacts ??= []);
					if (!artifacts.some(({ id }) => id === preview.id)) artifacts.push(preview);
				} else {
					block.tools.push(item);
				}
				toolIdsInBuffer.add(item.id);
			}
		} else if (item.type === 'subagent' && currentAssistantId) {
			const block = map.get(currentAssistantId);
			if (block) {
				block.subagents.push(item);
				subagentIdsInBuffer.add(item.id);
			}
		} else if (item.type === 'error' && currentAssistantId) {
			const block = map.get(currentAssistantId);
			if (block) {
				block.errors.push(item);
				errorIdsInBuffer.add(item.id);
			}
		}
	}

	return { map, toolIdsInBuffer, subagentIdsInBuffer, memoryIdsInBuffer, errorIdsInBuffer };
}

export function buildAssistantTimeline(
	assistantId: string,
	items: readonly ChatItem[],
	attribution?: ThinkingAttribution
): TimelineEntry[] {
	const attr = attribution ?? buildThinkingAttribution(items);
	const assistant = items.find(
		(item): item is AssistantItem => item.type === 'assistant' && item.id === assistantId
	);
	if (!assistant) return [];

	const block = attr.map.get(assistantId);
	const tools = block?.tools ?? [];
	const subagents = block?.subagents ?? [];
	const errors = block?.errors ?? [];
	const memories = block?.memories ?? [];
	const segments = getReasoningSegments(assistant.reasoning);
	const timeline: TimelineEntry[] = [];

	if (memories.length > 0) {
		timeline.push({ kind: 'memory', memories });
	}

	if (segments.length === 0) {
		for (const tool of tools) {
			timeline.push({ kind: 'tool', tool });
		}
		for (const subagent of subagents) {
			timeline.push({ kind: 'subagent', subagent });
		}
		for (const error of errors) {
			timeline.push({ kind: 'error', error });
		}
		return timeline;
	}

	for (let i = 0; i < segments.length; i++) {
		const segment = segments[i];
		timeline.push({
			kind: 'reasoning',
			segmentIndex: i,
			text: segment.text,
			pending: segment.pending
		});
		for (const tool of tools) {
			const placement = tool.afterSegment ?? segments.length - 1;
			if (placement === i) {
				timeline.push({ kind: 'tool', tool });
			}
		}
	}

	const placed = new Set(
		tools.filter((tool) => tool.afterSegment !== undefined).map((tool) => tool.id)
	);
	for (const tool of tools) {
		if (!placed.has(tool.id)) {
			timeline.push({ kind: 'tool', tool });
		}
	}

	for (const subagent of subagents) {
		timeline.push({ kind: 'subagent', subagent });
	}

	for (const error of errors) {
		timeline.push({ kind: 'error', error });
	}

	return timeline;
}

export function coalesceReasoningEntries(entries: readonly TimelineEntry[]): TimelineEntry[] {
	const out: TimelineEntry[] = [];
	for (const entry of entries) {
		const prev = out[out.length - 1];
		if (entry.kind === 'reasoning' && prev?.kind === 'reasoning') {
			const text = [prev.text.trim(), entry.text.trim()].filter(Boolean).join('\n\n');
			out[out.length - 1] = {
				kind: 'reasoning',
				segmentIndex: prev.segmentIndex,
				text,
				pending: prev.pending === true || entry.pending === true
			};
			continue;
		}
		out.push(entry);
	}
	return out;
}

export function isTimelineEntryToggleDisabled(entry: TimelineEntry): boolean {
	if (entry.kind === 'reasoning') return entry.pending === true;
	if (entry.kind === 'tool') return entry.tool.pending === true;
	if (entry.kind === 'subagent') {
		const subagent = entry.subagent;
		return (
			subagent.pending === true ||
			subagent.status === 'running' ||
			subagent.status === 'pending'
		);
	}
	return false;
}

export function shouldGroupAssistantTimeline(
	assistant: AssistantItem,
	timeline: TimelineEntry[]
): boolean {
	if (timeline.length === 0) return false;
	for (const entry of timeline) {
		if (entry.kind === 'tool' && isPinnedJobProposalTool(entry.tool)) {
			return false;
		}
	}
	if (timeline.length >= 2) return true;
	if (!assistant.pending) return true;
	return assistant.text.trim().length > 0;
}

export function defaultActivityGroupExpanded(
	assistant: AssistantItem,
	streamingAssistantId: string | null,
	sessionStreaming: boolean
): boolean {
	if (sessionStreaming && assistant.id === streamingAssistantId) return true;
	return !assistant.text.trim();
}

export function isAssistantResponseActive(
	assistant: AssistantItem,
	streamingAssistantId: string | null,
	sessionStreaming: boolean
): boolean {
	return !assistant.text.trim() || (assistant.id === streamingAssistantId && sessionStreaming);
}

export function defaultThinkingExpanded(
	_segmentIndex: number,
	_pending: boolean | undefined,
	_assistant: AssistantItem,
	_streamingAssistantId: string | null,
	_sessionStreaming: boolean
): boolean {
	return false;
}
