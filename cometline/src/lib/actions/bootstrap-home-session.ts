import { navigateToSession } from '#lib/actions/navigate-to-session.js';
import { connectionState } from '#lib/stores/runtime.svelte.js';
import { sessionStore } from '#lib/stores/session.svelte.js';
import { sessionVisitHistory } from '#lib/stores/session-visit-history.svelte.js';
import { shellStore } from '#lib/stores/shell.svelte.js';
import type { Session } from '#lib/types.js';

export type BootstrapHomeSessionDeps = {
	connectionStatus: () => typeof connectionState.status;
	workspacePath: () => string;
	sessionsLoaded: () => boolean;
	sessions: () => readonly Session[];
	mostRecentSessionId: (exists: (sessionId: string) => boolean) => string | null;
	navigateToSession: (session: Session) => Promise<unknown>;
};

const defaultDeps: BootstrapHomeSessionDeps = {
	connectionStatus: () => connectionState.status,
	workspacePath: () => shellStore.defaultWorkspacePath || shellStore.workspacePath,
	sessionsLoaded: () => sessionStore.loaded,
	sessions: () => sessionStore.sessions,
	mostRecentSessionId: (exists) => sessionVisitHistory.mostRecent(exists),
	navigateToSession
};

export function recentSession(
	sessions: readonly Session[],
	mostRecentSessionId = defaultDeps.mostRecentSessionId
) {
	const recentId = mostRecentSessionId((id) => sessions.some((session) => session.id === id));
	return (
		sessions.find((session) => session.id === recentId) ??
		sessions.reduce<Session | undefined>(
			(latest, session) =>
				!latest || session.updated_at > latest.updated_at ? session : latest,
			undefined
		)
	);
}

export async function bootstrapHomeSession(
	deps: BootstrapHomeSessionDeps = defaultDeps
): Promise<boolean> {
	if (deps.connectionStatus() !== 'ready') return false;
	const workspace = deps.workspacePath().trim();
	if (!workspace || workspace === '/') return false;
	if (!deps.sessionsLoaded()) return false;

	const session = recentSession(deps.sessions(), deps.mostRecentSessionId);
	if (!session) return false;
	await deps.navigateToSession(session);
	return true;
}
