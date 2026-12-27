import { describe, expect, it } from 'vitest';
import {
	handoffReplyBoundary,
	handoffRepliesForAssistant
} from '#lib/features/chat/parse-handoff-reply.js';
import { itemsFromTranscript } from './chat-transcript';
import type { TranscriptItem } from '#lib/types.js';

const pendingHandoff = {
	type: 'tool' as const,
	tool_name: 'handoff_space',
	tool_input: { to_persona_id: 'poteto' },
	tool_output: '{"session_id":"chat","status":"pending"}'
};

describe('itemsFromTranscript', () => {
	it('keeps a paragraph between assistant steps from the same turn', () => {
		const items = itemsFromTranscript([
			{ type: 'assistant', text: '我先看 README。\n' },
			{ type: 'tool', tool_name: 'read_file', tool_input: { path: 'README.md' } },
			{ type: 'assistant', text: 'README 只看到開頭。' }
		]);
		expect(items[0]).toMatchObject({
			type: 'assistant',
			text: '我先看 README。\n\nREADME 只看到開頭。'
		});
	});

	it('keeps a waiting handoff on the sent bubble', () => {
		const items = itemsFromTranscript([
			{ type: 'user', text: 'ask' },
			pendingHandoff,
			{ type: 'assistant', text: 'sent' }
		]);
		const sent = items.find((item) => item.type === 'assistant');
		expect(items.filter((item) => item.type === 'assistant')).toHaveLength(1);
		expect(sent && handoffRepliesForAssistant(items, sent.id)).toEqual([
			{ id: 'history-1', personaId: 'poteto', sessionId: 'chat' }
		]);
		expect(items.some((item) => item.type === 'status')).toBe(false);
	});

	it('keeps same-turn work in one bubble when a handoff is still waiting', () => {
		const items = itemsFromTranscript([
			{ type: 'assistant', text: 'I will ask.' },
			pendingHandoff,
			{
				type: 'tool',
				tool_name: 'read',
				tool_input: { path: 'README.md' },
				tool_output: 'ok'
			},
			{ type: 'assistant', text: 'Sent.' }
		]);
		expect(items.filter((item) => item.type === 'assistant')).toEqual([
			expect.objectContaining({ type: 'assistant', text: 'I will ask.\n\nSent.' })
		]);
		const sent = items.find((item) => item.type === 'assistant');
		expect(sent && handoffRepliesForAssistant(items, sent.id)).toEqual([
			{ id: 'history-1', personaId: 'poteto', sessionId: 'chat' }
		]);
	});

	it('moves the handoff card onto the reply bubble and off the sent bubble', () => {
		expect(handoffReplyBoundary).toBe('cometmind:handoff-reply:v1');
		const items = itemsFromTranscript([
			{ type: 'user', text: 'ask' },
			pendingHandoff,
			{ type: 'assistant', text: 'sent' },
			{ type: 'system', text: handoffReplyBoundary },
			{ type: 'assistant', text: 'pong' }
		]);
		const assistants = items.filter((item) => item.type === 'assistant');
		expect(assistants.map((item) => (item.type === 'assistant' ? item.text : ''))).toEqual([
			'sent',
			'pong'
		]);
		const reply = assistants[1];
		const sent = assistants[0];
		expect(reply && sent).toBeTruthy();
		if (!reply || !sent || reply.type !== 'assistant' || sent.type !== 'assistant') return;
		expect(handoffRepliesForAssistant(items, sent.id)).toEqual([]);
		expect(handoffRepliesForAssistant(items, reply.id)).toEqual([
			{ id: 'history-1', personaId: 'poteto', sessionId: 'chat' }
		]);
		const toolIndex = items.findIndex(
			(item) => item.type === 'tool' && item.toolName === 'handoff_space'
		);
		expect(toolIndex).toBeGreaterThan(items.findIndex((item) => item.id === sent.id));
		expect(toolIndex).toBeLessThan(items.findIndex((item) => item.id === reply.id));
		expect(items.some((item) => item.type === 'status')).toBe(false);
	});

	it('opens an empty reply bubble when the follow-up has not written text yet', () => {
		const items = itemsFromTranscript([
			{ type: 'assistant', text: 'sent' },
			pendingHandoff,
			{ type: 'system', text: handoffReplyBoundary }
		]);
		const assistants = items.filter((item) => item.type === 'assistant');
		expect(assistants).toHaveLength(2);
		expect(assistants[1]).toMatchObject({ type: 'assistant', text: '' });
		if (assistants[1]?.type !== 'assistant' || assistants[0]?.type !== 'assistant') return;
		expect(handoffRepliesForAssistant(items, assistants[0].id)).toEqual([]);
		expect(handoffRepliesForAssistant(items, assistants[1].id)).toEqual([
			{ id: 'history-1', personaId: 'poteto', sessionId: 'chat' }
		]);
	});

	it('does not give a later user turn the previous handoff card', () => {
		const items = itemsFromTranscript([
			{ type: 'user', text: 'ask' },
			pendingHandoff,
			{ type: 'assistant', text: 'sent' },
			{ type: 'system', text: handoffReplyBoundary },
			{ type: 'assistant', text: 'pong' },
			{ type: 'user', text: 'next' },
			{ type: 'assistant', text: 'later' }
		]);
		const reply = items.find((item) => item.type === 'assistant' && item.text === 'pong');
		const later = items.find((item) => item.type === 'assistant' && item.text === 'later');
		expect(reply && later).toBeTruthy();
		if (!reply || !later) return;
		expect(handoffRepliesForAssistant(items, reply.id)).toEqual([
			{ id: 'history-1', personaId: 'poteto', sessionId: 'chat' }
		]);
		expect(handoffRepliesForAssistant(items, later.id)).toEqual([]);
	});

	it('keeps two continued handoffs to the same chat as separate cards', () => {
		const again = {
			type: 'tool' as const,
			tool_name: 'handoff_space',
			tool_input: { to_persona_id: 'mina' },
			tool_output: '{"session_id":"same","status":"pending"}'
		};
		const items = itemsFromTranscript([
			{ type: 'user', text: 'again' },
			again,
			{ type: 'assistant', text: 'sent' },
			{ type: 'system', text: handoffReplyBoundary },
			again,
			{ type: 'assistant', text: 'still going' }
		]);
		const reply = items.findLast((item) => item.type === 'assistant');
		expect(reply?.type).toBe('assistant');
		if (reply?.type !== 'assistant') return;
		const replies = handoffRepliesForAssistant(items, reply.id);
		expect(replies).toEqual([
			{ id: 'history-1', personaId: 'mina', sessionId: 'same' },
			{ id: 'history-4', personaId: 'mina', sessionId: 'same' }
		]);
		expect(new Set(replies.map((card) => card.id)).size).toBe(replies.length);
	});

	it('maps user messages from transcript rows', () => {
		const items = itemsFromTranscript([
			{ type: 'user', text: 'Hi' },
			{ type: 'assistant', text: 'Hello' }
		]);
		expect(items).toHaveLength(2);
		expect(items[0]).toMatchObject({ type: 'user', text: 'Hi' });
		expect(items[1]).toMatchObject({ type: 'assistant', text: 'Hello' });
	});

	it('preserves user context chips from transcript rows', () => {
		const items = itemsFromTranscript([
			{
				type: 'user',
				text: 'look here',
				contexts: [
					{
						kind: 'file',
						title: 'notes.md',
						source: 'workspace-file:notes.md',
						role: 'viewing'
					},
					{
						kind: 'file',
						title: 'notes.md:2-3',
						source: 'workspace-file:notes.md#L2-L3'
					}
				]
			}
		]);
		expect(items[0]).toMatchObject({
			type: 'user',
			text: 'look here',
			contexts: [
				{
					kind: 'file',
					title: 'notes.md',
					source: 'workspace-file:notes.md',
					role: 'viewing'
				},
				{
					kind: 'file',
					title: 'notes.md:2-3',
					source: 'workspace-file:notes.md#L2-L3'
				}
			]
		});
	});

	it('merges assistant image refs into the assistant bubble', () => {
		const items = itemsFromTranscript([
			{ type: 'user', text: 'show me' },
			{
				type: 'assistant',
				media: [{ id: 'img1', media_type: 'image/png', alt: 'shot' }]
			},
			{ type: 'assistant', text: 'Here it is' }
		]);
		expect(items).toHaveLength(2);
		expect(items[1]).toMatchObject({
			type: 'assistant',
			text: 'Here it is',
			images: [{ id: 'img1', media_type: 'image/png', alt: 'shot' }]
		});
	});

	it('merges assistant video refs into the assistant bubble', () => {
		const items = itemsFromTranscript([
			{ type: 'user', text: 'clip' },
			{
				type: 'assistant',
				media: [{ id: 'vid1', media_type: 'video/mp4', alt: 'clip' }]
			},
			{ type: 'assistant', text: 'Here it is' }
		]);
		expect(items[1]).toMatchObject({
			type: 'assistant',
			text: 'Here it is',
			images: [{ id: 'vid1', media_type: 'video/mp4', alt: 'clip' }]
		});
	});

	it('keeps transcript errors attached to the assistant activity block', () => {
		const items = itemsFromTranscript([
			{ type: 'user', text: 'Run this' },
			{ type: 'tool', tool_name: 'read_file', tool_input: { path: 'README.md' } },
			{ type: 'error', text: 'provider failed' }
		]);

		expect(items.map((item) => item.type)).toEqual(['user', 'assistant', 'tool', 'error']);
		expect(items[1]).toMatchObject({ type: 'assistant', text: '' });
		expect(items[3]).toMatchObject({ type: 'error', text: 'provider failed' });
	});

	it('preserves buckets and infers them for historical bucketless memories', () => {
		const transcript = [
			{
				type: 'memory',
				memories: [
					{
						id: 'pref',
						content: 'Use concise replies',
						kind: 'preference',
						similarity: 1,
						effective_weight: 1
					},
					{
						id: 'task',
						content: 'Finished migration',
						kind: 'task_summary',
						similarity: 1,
						effective_weight: 1
					},
					{
						id: 'semantic',
						content: 'The app uses Svelte',
						kind: 'project',
						bucket: 'semantic',
						similarity: 0.9,
						effective_weight: 1
					}
				]
			}
		] as unknown as TranscriptItem[];

		const memory = itemsFromTranscript(transcript).find((item) => item.type === 'memory');
		expect(memory?.type).toBe('memory');
		if (memory?.type !== 'memory') return;
		expect(memory.memories.map((item) => item.bucket)).toEqual([
			'preference',
			'task_outcome',
			'semantic'
		]);
	});

	it('namespaces ids so prepended pages do not collide with the live tail', () => {
		const older = itemsFromTranscript([{ type: 'user', text: 'old' }], { idPrefix: 'older-1' });
		const recent = itemsFromTranscript([{ type: 'user', text: 'new' }], {
			idPrefix: 'history'
		});
		expect(older[0]?.id).toBe('older-1-0');
		expect(recent[0]?.id).toBe('history-0');
		expect(new Set([...older, ...recent].map((i) => i.id)).size).toBe(2);
	});
});
