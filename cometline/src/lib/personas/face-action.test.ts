import { describe, expect, it } from 'vitest';
import type { ChatItem } from '#lib/types.js';
import {
	DEFAULT_FACE_EXPRESSION,
	TOOL_SWIRL_AFTER_MS,
	faceActionForSpace,
	faceActionFromItems,
	faceExpressionForAction
} from './face-action';

const user: ChatItem = { id: 'u1', type: 'user', text: 'go' };
const thinking: ChatItem = { id: 'a1', type: 'assistant', text: '', pending: true };
const speaking: ChatItem = { id: 'a1', type: 'assistant', text: 'Hello' };
const tool: ChatItem = {
	id: 't1',
	type: 'tool',
	toolName: 'read_file',
	input: {},
	pending: true
};

describe('faceActionFromItems', () => {
	it('stays curious when the agent is idle', () => {
		expect(faceActionFromItems([user, speaking], false)).toBe('idle');
		expect(faceExpressionForAction('idle')).toBe(DEFAULT_FACE_EXPRESSION);
	});

	it('picks the expression from the current running action', () => {
		expect(faceActionFromItems([user], true)).toBe('thinking');
		expect(faceExpressionForAction('thinking')).toBe('thinking');
		expect(faceActionFromItems([user, thinking], true)).toBe('thinking');
		expect(
			faceActionFromItems([user, { ...thinking, activityPhase: 'retrieving_memories' }], true)
		).toBe('memory');
		expect(faceExpressionForAction('memory')).toBe(DEFAULT_FACE_EXPRESSION);
		expect(faceActionFromItems([user, thinking, tool], true, false, 1_000)).toBe('tools');
		expect(faceExpressionForAction('tools')).toBe('keen');
		expect(faceActionFromItems([user, speaking], true)).toBe('speaking');
		expect(faceExpressionForAction('speaking')).toBe('happy');
		expect(
			faceActionFromItems([user, { ...thinking, activityPhase: 'compacting_context' }], true)
		).toBe('waiting');
		expect(faceExpressionForAction('waiting')).toBe('doze');
		expect(
			faceActionFromItems(
				[user, { ...thinking, activityPhase: 'composing_response', text: 'Hi' }],
				true
			)
		).toBe('composing');
		expect(faceExpressionForAction('composing')).toBe('writing');
	});

	it('keeps a short tool run keen and swirls after it lingers', () => {
		const startedAt = 1_000;
		const running = { ...tool, startedAt };
		expect(faceActionFromItems([user, running], true, false, startedAt + 500)).toBe('tools');
		expect(
			faceActionFromItems([user, running], true, false, startedAt + TOOL_SWIRL_AFTER_MS)
		).toBe('swirl');
		expect(faceExpressionForAction('swirl')).toBe('swirl');
	});

	it('shows a wide face after a failed turn', () => {
		expect(faceActionFromItems([user, { id: 'e1', type: 'error', text: 'nope' }], false)).toBe(
			'error'
		);
		expect(faceActionFromItems([user], false, true)).toBe('error');
		expect(faceExpressionForAction('error')).toBe('wow');
	});
});

describe('faceActionForSpace', () => {
	it('keeps the watched idle face calm and sleeps the others', () => {
		expect(
			faceActionForSpace({ running: false, unread: false, failed: false, watching: true })
		).toBe('idle');
		expect(
			faceActionForSpace({ running: false, unread: false, failed: false, watching: false })
		).toBe('sleep');
		expect(faceExpressionForAction('sleep')).toBe('doze');
	});

	it('winks at unread output and widens after a failed run', () => {
		expect(
			faceActionForSpace({ running: false, unread: true, failed: false, watching: false })
		).toBe('notify');
		expect(faceExpressionForAction('notify')).toBe('wink');
		expect(
			faceActionForSpace({ running: false, unread: true, failed: true, watching: false })
		).toBe('error');
	});

	it('uses the open transcript while that space is running', () => {
		expect(
			faceActionForSpace({ running: true, unread: false, failed: false, watching: true })
		).toBe('thinking');
		expect(
			faceActionForSpace({
				running: true,
				unread: false,
				failed: false,
				watching: true,
				items: [user, speaking]
			})
		).toBe('speaking');
	});
});
