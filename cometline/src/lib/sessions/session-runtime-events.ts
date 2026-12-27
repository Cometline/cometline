import { notifyQueuePopped } from '#lib/actions/queue-popped.js';
import { contextCompactionStore } from '#lib/features/chat/context-compaction.svelte.js';
import type { Session, StreamEvent } from '#lib/types.js';

export interface SessionRuntimeEventDeps {
	getActiveSessionId: () => string | null;
	setRunning: (sessionId: string, running: boolean) => void;
	refreshTranscript: (sessionId: string) => Promise<void>;
	resumeRun: (sessionId: string) => Promise<void>;
	refreshSession: (sessionId: string) => Promise<Session>;
	updateSession: (session: Session) => void;
	isStreamingFor?: (sessionId: string) => boolean;
	hasLocalStream?: (sessionId: string) => boolean;
	/**
	 * True once when this window just finished reducing the run.
	 * A new run_started consumes a stale note so a later finish still reloads.
	 */
	consumeLocalRunSettled?: (sessionId: string) => boolean;
}

export async function applySessionRuntimeEvent(
	event: StreamEvent,
	deps: SessionRuntimeEventDeps
): Promise<boolean> {
	if (event.type === 'queue_popped') {
		if (event.source === 'user' && event.session_id && event.id) {
			notifyQueuePopped(event.session_id, event.id);
		}
		return true;
	}
	if (event.type === 'run_started') {
		deps.consumeLocalRunSettled?.(event.session_id);
		deps.setRunning(event.session_id, true);
		if (deps.getActiveSessionId() !== event.session_id) return true;
		if (deps.hasLocalStream?.(event.session_id) || deps.isStreamingFor?.(event.session_id))
			return true;
		await deps.refreshTranscript(event.session_id);
		await deps.resumeRun(event.session_id);
		return true;
	}
	if (event.type === 'run_finished') {
		if (contextCompactionStore.isCompacting(event.session_id)) return true;
		deps.setRunning(event.session_id, false);
		const locallySettled = deps.consumeLocalRunSettled?.(event.session_id) ?? false;
		if (deps.getActiveSessionId() !== event.session_id) return true;
		if (locallySettled || deps.hasLocalStream?.(event.session_id)) return true;
		await deps.refreshTranscript(event.session_id);
		return true;
	}
	if (event.type !== 'session_cleared') return false;

	const [, latest] = await Promise.allSettled([
		deps.refreshTranscript(event.session_id),
		deps.refreshSession(event.session_id)
	]);
	if (latest.status === 'fulfilled') deps.updateSession(latest.value);
	return true;
}

export async function reconcileActiveSession(deps: SessionRuntimeEventDeps): Promise<boolean> {
	const sessionId = deps.getActiveSessionId();
	if (!sessionId) return false;

	const latest = await deps.refreshSession(sessionId);
	if (deps.getActiveSessionId() !== sessionId) return false;
	deps.updateSession(latest);
	if (deps.hasLocalStream?.(sessionId) || deps.isStreamingFor?.(sessionId)) return true;
	await deps.refreshTranscript(sessionId);
	if (latest.running && !latest.compacting) {
		void deps.resumeRun(sessionId).catch(() => undefined);
	}
	return true;
}
