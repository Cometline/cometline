import type { ChatItem } from '#lib/types.js';

export interface HandoffReply {
	personaId: string;
	sessionId: string;
	reply: string;
}

export function parseHandoffReply(item: Extract<ChatItem, { type: 'tool' }>): HandoffReply | null {
	if (item.toolName !== 'handoff_space' || item.pending || item.error || !item.output)
		return null;
	try {
		const input: unknown = typeof item.input === 'string' ? JSON.parse(item.input) : item.input;
		const result: unknown = JSON.parse(item.output);
		if (!input || typeof input !== 'object' || !('to_persona_id' in input)) return null;
		if (
			!result ||
			typeof result !== 'object' ||
			!('session_id' in result) ||
			!('reply' in result)
		) {
			return null;
		}
		const personaId = typeof input.to_persona_id === 'string' && input.to_persona_id.trim();
		const sessionId = typeof result.session_id === 'string' && result.session_id.trim();
		if (!personaId || !sessionId || typeof result.reply !== 'string') return null;
		return { personaId, sessionId, reply: result.reply };
	} catch {
		return null;
	}
}
