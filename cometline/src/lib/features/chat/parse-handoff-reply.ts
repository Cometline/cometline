import type { ChatItem } from '#lib/types.js';

export interface HandoffReply {
	// Tool row id. A continued handoff repeats persona and session, so the card
	// key cannot be that pair.
	id: string;
	personaId: string;
	sessionId: string;
}

// Transcript-only split written before a handoff follow-up run. The desktop
// starts a reply bubble here. It is not model history and not a user message.
// Must match cometmind handoffReplyBoundary.
export const handoffReplyBoundary = 'cometmind:handoff-reply:v1';

export function isHandoffReplyBoundary(item: { type: string; text?: string }): boolean {
	return item.type === 'system' && item.text?.trim() === handoffReplyBoundary;
}

function turnBounds(items: readonly ChatItem[], index: number): { start: number; end: number } {
	let start = index;
	while (start > 0 && items[start - 1].type !== 'user') start--;
	let end = index + 1;
	while (end < items.length && items[end].type !== 'user') end++;
	return { start, end };
}

function handoffOwnerIndex(
	items: readonly ChatItem[],
	toolIndex: number,
	start: number,
	end: number
): number {
	for (let i = toolIndex + 1; i < end; i++) {
		if (items[i].type === 'assistant') return i;
	}
	for (let i = toolIndex - 1; i >= start; i--) {
		if (items[i].type === 'assistant') return i;
	}
	return -1;
}

export function handoffRepliesForAssistant(
	items: readonly ChatItem[],
	assistantId: string
): HandoffReply[] {
	const assistantIndex = items.findIndex((entry) => entry.id === assistantId);
	if (assistantIndex < 0) return [];
	const { start, end } = turnBounds(items, assistantIndex);
	const replies: HandoffReply[] = [];
	for (let i = start; i < end; i++) {
		const entry = items[i];
		if (entry.type !== 'tool') continue;
		const reply = parseHandoffReply(entry);
		if (!reply) continue;
		if (handoffOwnerIndex(items, i, start, end) === assistantIndex) replies.push(reply);
	}
	return replies;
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
		return { id: item.id, personaId, sessionId };
	} catch {
		return null;
	}
}
