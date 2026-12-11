import type { AgentMode, Session } from '#lib/types.js';

export function normalizeAgentMode(value: string | undefined): AgentMode {
	return value === 'cstack' || value === 'plan' ? 'cstack' : 'auto';
}

/** Fields a metadata refresh may write. Agent mode is never among them. */
export type SessionMetadataPatch = Pick<Session, 'title' | 'token_usage'> &
	Partial<Pick<Session, 'updated_at'>>;

export function applySessionMetadata(existing: Session, patch: SessionMetadataPatch): Session {
	return {
		...existing,
		title: patch.title,
		token_usage: patch.token_usage,
		updated_at: patch.updated_at ?? existing.updated_at
	};
}
