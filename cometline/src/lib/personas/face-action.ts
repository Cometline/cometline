import type { ChatItem } from '#lib/types.js';
import type { FaceExpressionId } from './face-token';

export type FaceAction =
	| 'idle'
	| 'thinking'
	| 'memory'
	| 'tools'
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
	memory: DEFAULT_FACE_EXPRESSION,
	tools: 'keen',
	swirl: 'swirl',
	speaking: 'happy',
	composing: 'writing',
	waiting: 'doze',
	error: 'wow',
	notify: 'wink',
	sleep: 'doze'
};

export function faceExpressionForAction(action: FaceAction): FaceExpressionId {
	return ACTION_EXPRESSION[action];
}

function pendingToolAction(item: Extract<ChatItem, { type: 'tool' }>, now: number): FaceAction {
	if (item.startedAt != null && now - item.startedAt >= TOOL_SWIRL_AFTER_MS) return 'swirl';
	return 'tools';
}

export function faceActionFromItems(
	items: readonly ChatItem[],
	streaming: boolean,
	failed = false,
	now = Date.now()
): FaceAction {
	if (failed) return 'error';
	if (!streaming) {
		return items.at(-1)?.type === 'error' ? 'error' : 'idle';
	}
	for (let i = items.length - 1; i >= 0; i -= 1) {
		const item = items[i]!;
		if (item.type === 'error') return 'error';
		if (item.type === 'tool' && item.pending) return pendingToolAction(item, now);
		if (item.type === 'subagent' && (item.pending || item.status === 'running')) return 'tools';
		if (item.type === 'memory') return 'memory';
		if (item.type === 'assistant') {
			if (item.activityPhase === 'running_tools') return 'tools';
			if (item.activityPhase === 'retrieving_memories') return 'memory';
			if (item.activityPhase === 'compacting_context') return 'waiting';
			if (item.activityPhase === 'composing_response') return 'composing';
			if (item.text.trim()) return 'speaking';
			return 'thinking';
		}
		if (item.type === 'user') return 'thinking';
	}
	return 'thinking';
}

export function faceActionForSpace(input: {
	running: boolean;
	unread: boolean;
	failed: boolean;
	watching: boolean;
	items?: readonly ChatItem[];
	now?: number;
}): FaceAction {
	if (input.running) {
		return input.items
			? faceActionFromItems(input.items, true, input.failed, input.now)
			: 'thinking';
	}
	if (input.failed) return 'error';
	if (input.unread) return 'notify';
	return input.watching ? 'idle' : 'sleep';
}
