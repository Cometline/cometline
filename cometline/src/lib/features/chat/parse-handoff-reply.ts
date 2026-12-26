import type { ChatItem } from '#lib/types.js';

export interface HandoffReply {
	personaId: string;
	sessionId: string;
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
		return { personaId, sessionId };
	} catch {
		return null;
	}
}
