import { describe, expect, it } from 'vitest';
import { handoffReplyBoundary } from '#lib/features/chat/parse-handoff-reply.js';
import { assistantLayouts } from '#lib/features/chat/chat-items.test-helper.js';
import { itemsFromTranscript } from './chat-transcript';
import type { ChatItem, TranscriptItem } from '#lib/types.js';

function handoffRepliesForAssistant(items: ChatItem[], id: string) {
	const layout = assistantLayouts(items).find((candidate) => candidate.item.id === id);
	return layout!.handoffs.map((chip) => chip.reply);
}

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

	it('keeps sent cards in place across a user steer and out-of-order replies', () => {
		function send(id: string, persona: string) {
			return {
				...pendingHandoff,
				tool_input: { to_persona_id: persona },
				tool_output: JSON.stringify({
					session_id: persona,
					status: 'pending',
					handoff_id: id
				})
			};
		}
		function receive(id: string, persona: string) {
			const metadata = {
				handoff_id: id,
				persona_id: persona,
				session_id: persona,
				status: 'completed'
			};
			return {
				type: 'system' as const,
				text: `${handoffReplyBoundary} ${JSON.stringify(metadata)}`
			};
		}
		const items = itemsFromTranscript([
			{ type: 'assistant', text: 'asking both' },
			send('a', 'minako'),
			send('b', 'souma'),
			{ type: 'user', text: 'also check tests' },
			{ type: 'assistant', text: 'ok' },
			receive('b', 'souma'),
			{ type: 'assistant', text: 'first' },
			send('c', 'minako'),
			receive('a', 'minako'),
			{ type: 'assistant', text: 'second' },
			receive('c', 'minako')
		]);
		const bubbles = items.filter((item) => item.type === 'assistant');
		expect(bubbles.map((item) => item.text)).toEqual([
			'asking both',
			'ok',
			'first',
			'second',
			''
		]);
		expect(
			bubbles.map((item) =>
				handoffRepliesForAssistant(items, item.id).map((card) => [card.id, card.personaId])
			)
		).toEqual([
			[
				['sent:a', 'minako'],
				['sent:b', 'souma']
			],
			[],
			[
				['received:b', 'souma'],
				['sent:c', 'minako']
			],
			[['received:a', 'minako']],
			[['received:c', 'minako']]
		]);
	});

	it.each(['', ' {bad', ' {}'])(
		'splits a legacy or incomplete marker without guessing a sender: %s',
		(suffix) => {
			const items = itemsFromTranscript([
				{ type: 'assistant', text: 'sent' },
				pendingHandoff,
				{ type: 'system', text: handoffReplyBoundary + suffix },
				{ type: 'assistant', text: 'pong' }
			]);
			const bubbles = items.filter((item) => item.type === 'assistant');
			expect(bubbles.map((item) => item.text)).toEqual(['sent', 'pong']);
			expect(bubbles.map((item) => handoffRepliesForAssistant(items, item.id))).toEqual([
				[{ id: 'history-1', personaId: 'poteto', sessionId: 'chat' }],
				[]
			]);
		}
	);

	it('keeps separate legacy sends to the same chat', () => {
		const items = itemsFromTranscript([pendingHandoff, pendingHandoff]);
		expect(handoffRepliesForAssistant(items, items[0].id).map((card) => card.id)).toEqual([
			'history-0',
			'history-1'
		]);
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
