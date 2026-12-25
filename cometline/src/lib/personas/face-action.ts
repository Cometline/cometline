import type { ChatItem } from '#lib/types.js';
import type { FaceExpressionId } from './face-token';

export type FaceAction =
	| 'idle'
	| 'thinking'
	| 'memory'
	| 'tools'
	| 'speaking'
	| 'waiting'
	| 'error'
	| 'notify'
	| 'sleep';

const ACTION_EXPRESSION: Record<FaceAction, FaceExpressionId> = {
	idle: 'calm',
	thinking: 'focus',
	memory: 'curio',
	tools: 'keen',
	speaking: 'happy',
	waiting: 'doze',
	error: 'wow',
	notify: 'wink',
	sleep: 'doze'
};

export function faceExpressionForAction(action: FaceAction): FaceExpressionId {
	return ACTION_EXPRESSION[action];
}

export function faceActionFromItems(
	items: readonly ChatItem[],
	streaming: boolean,
	failed = false
): FaceAction {
	if (failed) return 'error';
	if (!streaming) {
		return items.at(-1)?.type === 'error' ? 'error' : 'idle';
	}
	for (let i = items.length - 1; i >= 0; i -= 1) {
		const item = items[i]!;
		if (item.type === 'error') return 'error';
		if (item.type === 'tool' && item.pending) return 'tools';
		if (item.type === 'subagent' && (item.pending || item.status === 'running')) return 'tools';
		if (item.type === 'memory') return 'memory';
		if (item.type === 'assistant') {
			if (item.activityPhase === 'running_tools') return 'tools';
			if (item.activityPhase === 'retrieving_memories') return 'memory';
			if (item.activityPhase === 'compacting_context') return 'waiting';
			if (item.activityPhase === 'composing_response' || item.text.trim()) return 'speaking';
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
}): FaceAction {
	if (input.running) {
		return input.items ? faceActionFromItems(input.items, true, input.failed) : 'thinking';
	}
	if (input.failed) return 'error';
	if (input.unread) return 'notify';
	return input.watching ? 'idle' : 'sleep';
}
