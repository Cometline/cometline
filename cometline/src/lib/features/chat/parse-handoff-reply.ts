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
