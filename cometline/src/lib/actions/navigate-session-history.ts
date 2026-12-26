import { navigateToSession } from '#lib/actions/navigate-to-session.js';
import { switchSpace } from '#lib/actions/switch-space.js';
import { getSession } from '#lib/client/cometmind.js';
import { activeSpaceId } from '#lib/space-id.js';
import { sessionVisitHistory } from '#lib/stores/session-visit-history.svelte.js';
import { sessionStore } from '#lib/stores/session.svelte.js';

async function rememberedSessions(): Promise<Set<string>> {
	const ids = new Set(sessionStore.sessions.map((session) => session.id));
	const stack = sessionVisitHistory.visitIds();
	await Promise.all(
		stack
			.filter((id) => !ids.has(id))
			.map(async (id) => {
				try {
					await getSession(id);
					ids.add(id);
				} catch {
					/* deleted sessions stay out of the history */
				}
			})
	);
	return ids;
}

export async function navigateSessionHistory(direction: 'back' | 'forward') {
	const exists = await rememberedSessions();
	const targetId =
		direction === 'back'
			? sessionVisitHistory.goBack((id) => exists.has(id))
			: sessionVisitHistory.goForward((id) => exists.has(id));
	if (!targetId) return;

	const local = sessionStore.sessions.find((item) => item.id === targetId);
	const session = local ?? (await getSession(targetId).catch(() => null));
	if (!session) return;
	if ((session.persona_id || '') !== activeSpaceId()) {
		await switchSpace(session.persona_id || activeSpaceId(), session.id);
		return;
	}

	navigateToSession(session, { fromHistory: true, commitSidebarOrder: false });
}

export async function navigateToRecentSession() {
	const exists = await rememberedSessions();
	const targetId = sessionVisitHistory.mostRecent((id) => exists.has(id));
	if (!targetId) return;

	const local = sessionStore.sessions.find((item) => item.id === targetId);
	const session = local ?? (await getSession(targetId).catch(() => null));
	if (!session) return;
	if ((session.persona_id || '') !== activeSpaceId()) {
		await switchSpace(session.persona_id || activeSpaceId(), session.id);
		return;
	}

	navigateToSession(session);
}
