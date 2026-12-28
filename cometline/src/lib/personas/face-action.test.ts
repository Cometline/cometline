import { describe, expect, it } from 'vitest';
import type { ChatItem } from '#lib/types.js';
import {
	DEFAULT_FACE_EXPRESSION,
	TOOL_SWIRL_AFTER_MS,
	faceActionForSpace,
	faceExpressionForTurn,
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
		expect(faceExpressionForAction('memory')).toBe('focus');
		expect(faceActionFromItems([user, thinking, tool], true, false, 1_000)).toBe('tools');
		expect(faceExpressionForAction('tools')).toBe('keen');
		expect(faceActionFromItems([user, speaking], true)).toBe('composing');
		expect(faceActionFromItems([user, speaking], false)).toBe('idle');
		expect(faceExpressionForAction('speaking')).toBe('happy');
		expect(
			faceActionFromItems([user, { ...thinking, activityPhase: 'compacting_context' }], true)
		).toBe('waiting');
		expect(faceExpressionForAction('waiting')).toBe('listen');
		expect(
			faceActionFromItems(
				[user, { ...thinking, activityPhase: 'composing_response', text: 'Hi' }],
				true
			)
		).toBe('composing');
		expect(faceExpressionForAction('composing')).toBe('writing');
	});

	it('lets a live thinking or composing phase win over a pending tool', () => {
		const thinkingHost: ChatItem = {
			...thinking,
			activityPhase: 'contacting_model',
			text: 'already said something'
		};
		expect(faceActionFromItems([user, thinkingHost, tool], true, false, 1_000)).toBe(
			'thinking'
		);
		expect(
			faceActionFromItems(
				[user, { ...thinkingHost, activityPhase: 'composing_response' }, tool],
				true,
				false,
				1_000
			)
		).toBe('composing');
		expect(faceActionFromItems([user, thinking, tool], true, false, 1_000)).toBe('tools');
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

	it('keeps thinking while a reasoning block is still open', () => {
		const reasoning = {
			...speaking,
			reasoning: { segments: [{ text: 'let me check', pending: true }] }
		};
		expect(faceActionFromItems([user, { ...reasoning, text: 'Already said' }], true)).toBe(
			'thinking'
		);
		expect(faceActionFromItems([user, reasoning], true)).toBe('thinking');
		expect(faceActionFromItems([user, reasoning], false)).toBe('thinking');
		expect(
			faceActionFromItems(
				[
					user,
					{ ...reasoning, reasoning: { segments: [{ text: 'done', pending: false }] } }
				],
				false
			)
		).toBe('idle');
	});

	it('uses a different face for a pending MCP tool', () => {
		const mcp: ChatItem = {
			...tool,
			toolName: 'use_mcp_tool',
			input: { name: 'mcp_server-1_web_search' },
			startedAt: 1_000
		};
		const search: ChatItem = { ...tool, toolName: 'search_mcp_tools', startedAt: 1_000 };
		expect(faceActionFromItems([user, mcp], true, false, 1_500)).toBe('mcp');
		expect(faceActionFromItems([user, search], true, false, 1_500)).toBe('mcp');
		expect(faceExpressionForAction('mcp')).toBe('link');
		expect(faceExpressionForAction('mcp')).not.toBe(faceExpressionForAction('tools'));
		expect(
			faceActionFromItems(
				[user, { ...mcp, toolName: 'mcp_calendar_list' }],
				true,
				false,
				1500
			)
		).toBe('mcp');
		expect(faceActionFromItems([user, mcp], false, false, 1_500)).toBe('mcp');
		expect(faceActionFromItems([user, mcp], true, false, 1_000 + TOOL_SWIRL_AFTER_MS)).toBe(
			'swirl'
		);
	});

	it('does not keep an older turn activity after the user speaks again', () => {
		const previous: ChatItem = {
			id: 'a0',
			type: 'assistant',
			text: 'done',
			activityPhase: 'composing_response'
		};
		const next: ChatItem = { id: 'u2', type: 'user', text: 'again' };
		expect(faceActionFromItems([user, previous, next], false)).toBe('idle');
		expect(faceActionFromItems([user, previous, next], true)).toBe('thinking');
	});

	it('listens while a question is waiting for an answer', () => {
		const ask = { ...tool, toolName: 'ask_user', startedAt: 1_000 };
		expect(faceActionFromItems([user, ask], false, false, 9_000)).toBe('waiting');
		expect(faceExpressionForAction('waiting')).toBe('listen');
	});

	it('shows a wide face after a failed turn', () => {
		expect(faceActionFromItems([user, { id: 'e1', type: 'error', text: 'nope' }], false)).toBe(
			'error'
		);
		expect(faceActionFromItems([user], false, true)).toBe('error');
		expect(faceExpressionForAction('error')).toBe('wow');
	});
});

describe('faceExpressionForTurn', () => {
	it('holds the resting face until the destination face is visible', () => {
		expect(
			faceExpressionForTurn({
				running: true,
				failed: false,
				items: [user],
				holdRest: true
			})
		).toBe(DEFAULT_FACE_EXPRESSION);
		expect(
			faceExpressionForTurn({
				running: true,
				failed: false,
				items: [user],
				holdRest: false
			})
		).toBe('thinking');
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
		).toBe('composing');
	});
});
