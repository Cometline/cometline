import type { ContextCompactionResult } from '#lib/generated/cometmind-api/index.js';
import type { ContextBudgetSnapshot } from '#lib/context-window.js';
import { compactSessionContext, getSession } from '#lib/client/cometmind.js';
import { appToastStore } from '#lib/stores/app-toasts.svelte.js';
import { sessionStore } from '#lib/stores/session.svelte.js';
import { isRunConflict } from './chat-errors';

export type CompactionFeedback = {
	tone: 'success' | 'warning' | 'error';
	label: string;
	detail: string;
};

export function compactionFeedback(result: ContextCompactionResult): CompactionFeedback | null {
	if (result.status === 'compacted') {
		return {
			tone: 'success',
			label: 'Context compacted',
			detail: 'Earlier messages were folded into the session summary.'
		};
	}
	if (result.reason === 'cancelled') return null;
	return {
		tone: 'warning',
		label: 'Nothing to compact',
		detail: 'Recent messages already fit beside the summary.'
	};
}

function findSession(sessionId: string) {
	return sessionStore.sessions.find((session) => session.id === sessionId);
}

export function markCompacting(sessionId: string) {
	const current = findSession(sessionId);
	if (current) sessionStore.updateSession({ ...current, running: true, compacting: true });
}

export async function runContextCompaction(
	sessionId: string,
	noteContextBudget: (sessionId: string, budget: ContextBudgetSnapshot) => void,
	onSettled: () => void
): Promise<void> {
	try {
		const result = await compactSessionContext(sessionId);
		const feedback = compactionFeedback(result);
		if (feedback) appToastStore[feedback.tone](feedback.label, feedback.detail);
		if (result.status === 'compacted' && result.context_window) {
			noteContextBudget(sessionId, {
				estimated: result.estimated ?? 0,
				available: result.available ?? 0,
				contextWindow: result.context_window,
				compacted: true
			});
		}
	} catch (err) {
		if (isRunConflict(err)) return;
		const detail = err instanceof Error ? err.message : 'Context compaction failed';
		appToastStore.error('Could not compact context', detail);
	} finally {
		onSettled();
		try {
			sessionStore.updateSession(await getSession(sessionId));
		} catch {
			const existing = findSession(sessionId);
			if (existing) {
				sessionStore.updateSession({ ...existing, running: false, compacting: false });
			}
		}
	}
}

export async function waitForContextCompaction(sessionId: string): Promise<void> {
	const deadline = Date.now() + 5 * 60_000;
	while (Date.now() < deadline) {
		try {
			const latest = await getSession(sessionId);
			sessionStore.updateSession(latest);
			if (!latest.compacting) return;
		} catch {
			return;
		}
		await new Promise((resolve) => setTimeout(resolve, 500));
	}
}
