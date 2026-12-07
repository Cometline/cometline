import { navigateToSession } from '#lib/actions/navigate-to-session.js';
import { sessionVisitHistory } from '#lib/stores/session-visit-history.svelte.js';
import { sessionStore } from '#lib/stores/session.svelte.js';

function sessionExists(sessionId: string): boolean {
	return sessionStore.sessions.some((session) => session.id === sessionId);
}

export function navigateSessionHistory(direction: 'back' | 'forward') {
	const targetId =
		direction === 'back'
			? sessionVisitHistory.goBack(sessionExists)
			: sessionVisitHistory.goForward(sessionExists);
	if (!targetId) return;

	const session = sessionStore.sessions.find((item) => item.id === targetId);
	if (!session) return;

	navigateToSession(session, { fromHistory: true, commitSidebarOrder: false });
}

export function navigateToRecentSession() {
	const targetId = sessionVisitHistory.mostRecent(sessionExists);
	if (!targetId) return;

	const session = sessionStore.sessions.find((item) => item.id === targetId);
	if (!session) return;

	navigateToSession(session);
}
