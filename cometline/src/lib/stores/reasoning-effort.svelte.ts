import { SvelteMap } from 'svelte/reactivity';

const bySession = new SvelteMap<string, string>();

export function getReasoningEffort(sessionId: string): string {
	return bySession.get(sessionId) ?? '';
}

export function setReasoningEffort(sessionId: string, effort: string): void {
	if (effort) {
		bySession.set(sessionId, effort);
	} else {
		bySession.delete(sessionId);
	}
}
