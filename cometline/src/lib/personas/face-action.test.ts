import { describe, expect, it } from 'vitest';
import type { ChatItem } from '#lib/types.js';
import { faceActionFromItems, faceExpressionForAction } from './face-action';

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
	it('stays calm when the agent is idle', () => {
		expect(faceActionFromItems([user, speaking], false)).toBe('idle');
		expect(faceExpressionForAction('idle')).toBe('calm');
	});

	it('picks the expression from the current running action', () => {
		expect(faceActionFromItems([user], true)).toBe('thinking');
		expect(faceExpressionForAction('thinking')).toBe('focus');
		expect(faceActionFromItems([user, thinking], true)).toBe('thinking');
		expect(faceActionFromItems([user, { ...thinking, activityPhase: 'retrieving_memories' }], true)).toBe(
			'memory'
		);
		expect(faceExpressionForAction('memory')).toBe('curio');
		expect(faceActionFromItems([user, thinking, tool], true)).toBe('tools');
		expect(faceExpressionForAction('tools')).toBe('keen');
		expect(faceActionFromItems([user, speaking], true)).toBe('speaking');
		expect(faceExpressionForAction('speaking')).toBe('happy');
		expect(
			faceActionFromItems([user, { ...thinking, activityPhase: 'compacting_context' }], true)
		).toBe('waiting');
		expect(faceExpressionForAction('waiting')).toBe('doze');
	});

	it('shows a wide face after a failed turn', () => {
		expect(faceActionFromItems([user, { id: 'e1', type: 'error', text: 'nope' }], false)).toBe('error');
		expect(faceActionFromItems([user], false, true)).toBe('error');
		expect(faceExpressionForAction('error')).toBe('wow');
	});
});
