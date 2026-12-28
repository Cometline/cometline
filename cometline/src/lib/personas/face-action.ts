import { anyReasoningPending } from '#lib/features/chat/reasoning.js';
import type { ChatItem } from '#lib/types.js';
import type { FaceExpressionId } from './face-token';

export type FaceAction =
	| 'idle'
	| 'thinking'
	| 'memory'
	| 'tools'
	| 'mcp'
	| 'swirl'
	| 'speaking'
	| 'composing'
	| 'waiting'
	| 'error'
	| 'notify'
	| 'sleep';

/** A pending tool that has been running this long becomes swirl. */
export const TOOL_SWIRL_AFTER_MS = 4_000;

/** Resting face for every avatar. Change this and every bot follows. */
export const DEFAULT_FACE_EXPRESSION: FaceExpressionId = 'curious';

const ACTION_EXPRESSION: Record<FaceAction, FaceExpressionId> = {
	idle: DEFAULT_FACE_EXPRESSION,
	thinking: 'thinking',
	memory: 'focus',
	tools: 'keen',
	mcp: 'link',
	swirl: 'swirl',
	speaking: 'happy',
	composing: 'writing',
	waiting: 'listen',
	error: 'wow',
	notify: 'wink',
	sleep: 'doze'
};

export const FACE_ACTIONS = Object.keys(ACTION_EXPRESSION) as FaceAction[];

export function faceExpressionForAction(action: FaceAction): FaceExpressionId {
	return ACTION_EXPRESSION[action];
}

function isMcpTool(item: Extract<ChatItem, { type: 'tool' }>): boolean {
	if (item.toolName === 'use_mcp_tool' || item.toolName === 'search_mcp_tools') return true;
	return item.toolName.startsWith('mcp_');
}

function pendingToolAction(item: Extract<ChatItem, { type: 'tool' }>, now: number): FaceAction {
	if (item.toolName === 'ask_user') return 'waiting';
	if (item.startedAt != null && now - item.startedAt >= TOOL_SWIRL_AFTER_MS) return 'swirl';
	return isMcpTool(item) ? 'mcp' : 'tools';
}

export function faceActionForPhase(phase: string | undefined): FaceAction {
	if (phase === 'running_tools') return 'tools';
	if (phase === 'retrieving_memories') return 'memory';
	if (phase === 'compacting_context') return 'waiting';
	if (phase === 'composing_response') return 'composing';
	if (phase === 'thinking') return 'thinking';
	return 'thinking';
}

function assistantPhaseAction(item: Extract<ChatItem, { type: 'assistant' }>): FaceAction | null {
	if (item.activityPhase === 'running_tools') return 'tools';
	if (item.activityPhase === 'retrieving_memories') return 'memory';
	if (item.activityPhase === 'compacting_context') return 'waiting';
	if (item.activityPhase === 'composing_response') return 'composing';
	if (
		item.activityPhase === 'contacting_model' ||
		item.activityPhase === 'continuing' ||
		item.activityPhase === 'thinking'
	) {
		return 'thinking';
	}
	return null;
}

function currentTurnItems(items: readonly ChatItem[]): ChatItem[] {
	let start = 0;
	for (let i = items.length - 1; i >= 0; i -= 1) {
		if (items[i]?.type === 'user') {
			start = i;
			break;
		}
	}
	return items.slice(start);
}

function assistantAction(
	item: Extract<ChatItem, { type: 'assistant' }>,
	streaming: boolean
): FaceAction | null {
	const phase = assistantPhaseAction(item);
	if (phase) return phase;
	if (anyReasoningPending(item)) return 'thinking';
	if (streaming && item.text.trim()) return 'composing';
	if (item.pending) return 'thinking';
	return null;
}

export function faceActionFromItems(
	items: readonly ChatItem[],
	streaming: boolean,
	failed = false,
	now = Date.now()
): FaceAction {
	if (failed) return 'error';
	const turn = currentTurnItems(items);
	// A pending tool sits after the assistant row, so a reverse scan would
	// lock the face on keen for the whole turn. The live phase on that
	// assistant row is the current beat: thinking and composing must win.
	for (let i = turn.length - 1; i >= 0; i -= 1) {
		const item = turn[i]!;
		if (item.type !== 'assistant') continue;
		const phase = assistantPhaseAction(item);
		if (phase) return phase;
		break;
	}
	for (let i = turn.length - 1; i >= 0; i -= 1) {
		const item = turn[i]!;
		if (item.type === 'error') return streaming || i === turn.length - 1 ? 'error' : 'idle';
		if (item.type === 'tool' && item.pending) return pendingToolAction(item, now);
		if (item.type === 'subagent' && (item.pending || item.status === 'running')) {
			return 'tools';
		}
		if (item.type === 'memory') return streaming ? 'memory' : 'idle';
		if (item.type === 'assistant') {
			const action = assistantAction(item, streaming);
			if (action) return action;
		}
		if (item.type === 'user') return streaming ? 'thinking' : 'idle';
		if (!streaming) return 'idle';
	}
	return streaming ? 'thinking' : 'idle';
}

export function faceExpressionForTurn(input: {
	running: boolean;
	failed: boolean;
	items: readonly ChatItem[];
	now?: number;
	/** First-turn flight still covering the slot, or the slot still visibility:hidden. */
	holdRest?: boolean;
}): FaceExpressionId {
	if (input.holdRest) return DEFAULT_FACE_EXPRESSION;
	return faceExpressionForAction(
		faceActionForSpace({
			running: input.running,
			unread: false,
			failed: input.failed,
			watching: true,
			items: input.items,
			now: input.now
		})
	);
}

export function faceActionForSpace(input: {
	running: boolean;
	unread: boolean;
	failed: boolean;
	watching: boolean;
	items?: readonly ChatItem[];
	phase?: string;
	now?: number;
}): FaceAction {
	if (input.running) {
		if (input.items) return faceActionFromItems(input.items, true, input.failed, input.now);
		return faceActionForPhase(input.phase);
	}
	if (input.failed) return 'error';
	if (input.unread) return 'notify';
	return input.watching ? 'idle' : 'sleep';
}
