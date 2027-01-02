import type { WebContext } from '#lib/actions/start-chat.js';

const MAX_CONTEXT_TITLE_CHARS = 500;

export function normalizeAssistantSelection(text: string): string {
	return text.replace(/\s+/g, ' ').trim();
}

export function assistantResponseSource(sessionId: string, ordinal: number): string | null {
	return ordinal > 0 ? `assistant-response://${sessionId}/${ordinal}` : null;
}

export function buildAssistantResponseContext(opts: {
	sessionId: string;
	ordinal: number;
	selectedText: string;
}): WebContext | null {
	const content = opts.selectedText.trim();
	const source = assistantResponseSource(opts.sessionId, opts.ordinal);
	if (!content || !source) return null;
	const normalized = normalizeAssistantSelection(content);
	return {
		kind: 'message',
		title: Array.from(normalized).slice(0, MAX_CONTEXT_TITLE_CHARS).join(''),
		source,
		content: Array.from(content).slice(0, 50000).join('')
	};
}
