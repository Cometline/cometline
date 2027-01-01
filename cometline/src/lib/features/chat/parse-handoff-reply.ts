import type { ChatItem } from '#lib/types.js';

export interface HandoffReply {
	id: string;
	personaId: string;
	sessionId: string;
	status?: 'completed' | 'failed' | 'cancelled';
}

export const handoffReplyBoundary = 'cometmind:handoff-reply:v1';

export function incomingHandoff(value: unknown): HandoffReply | undefined {
	if (!value || typeof value !== 'object') return;
	const { handoff_id, persona_id, session_id, status } = value as Record<string, unknown>;
	if (
		typeof handoff_id !== 'string' ||
		!handoff_id.trim() ||
		typeof persona_id !== 'string' ||
		!persona_id.trim() ||
		typeof session_id !== 'string' ||
		!session_id.trim() ||
		(status !== 'completed' && status !== 'failed' && status !== 'cancelled')
	)
		return;
	return { id: `received:${handoff_id}`, personaId: persona_id, sessionId: session_id, status };
}

export function handoffRepliesForAssistant(
	items: readonly ChatItem[],
	assistantId: string
): HandoffReply[] {
	const index = items.findIndex((entry) => entry.id === assistantId);
	const host = items[index];
	if (host?.type !== 'assistant') return [];
	const cards = host.handoff ? [host.handoff] : [];
	for (let i = index + 1; i < items.length; i++) {
		const entry = items[i];
		if (entry.type === 'assistant' || entry.type === 'user') break;
		if (entry.type !== 'tool') continue;
		const sent = parseHandoffReply(entry);
		if (sent) cards.push(sent);
	}
	return cards;
}

export function parseHandoffReply(item: Extract<ChatItem, { type: 'tool' }>): HandoffReply | null {
	if (item.toolName !== 'handoff_space' || item.pending || item.error || !item.output)
		return null;
	try {
		const input: unknown = typeof item.input === 'string' ? JSON.parse(item.input) : item.input;
		const result: unknown = JSON.parse(item.output);
		if (!input || typeof input !== 'object' || !('to_persona_id' in input)) return null;
		if (!result || typeof result !== 'object' || !('session_id' in result)) return null;
		const personaId = typeof input.to_persona_id === 'string' && input.to_persona_id.trim();
		const sessionId = typeof result.session_id === 'string' && result.session_id.trim();
		if (!personaId || !sessionId) return null;
		const status = 'status' in result ? result.status : undefined;
		const reply = 'reply' in result ? result.reply : undefined;
		const pending = status === 'pending';
		const stored = status === undefined && typeof reply === 'string';
		if (!pending && !stored) return null;
		const id =
			'handoff_id' in result &&
			typeof result.handoff_id === 'string' &&
			result.handoff_id.trim();
		return { id: id ? `sent:${id}` : item.id, personaId, sessionId };
	} catch {
		return null;
	}
}
