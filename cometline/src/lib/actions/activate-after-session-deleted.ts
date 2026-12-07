import { startNewChat } from '#lib/actions/new-chat.js';
import { navigateToSession } from '#lib/actions/navigate-to-session.js';
import { flattenSessionsInSidebarOrder } from '#lib/sessions/group-by-workspace.js';
import { nextSessionAfterDelete } from '#lib/sessions/next-session-after-delete.js';
import { chatStore } from '#lib/stores/chat.svelte.js';
import { sessionStore } from '#lib/stores/session.svelte.js';
import { shellStore } from '#lib/stores/shell.svelte.js';
import type { Session } from '#lib/types.js';

export type ActivateAfterSessionDeletedOptions = {
	navigate?: (session: Session) => void | Promise<void>;
	createEmpty?: () => Promise<unknown>;
};

export async function activateAfterSessionDeleted(
	deletedId: string,
	sessionsBeforeDelete: readonly Session[],
	options: ActivateAfterSessionDeletedOptions = {}
): Promise<void> {
	chatStore.clear();
	const remainingIds = new Set(sessionStore.sessions.map((session) => session.id));
	const ordered = flattenSessionsInSidebarOrder(
		[...sessionsBeforeDelete],
		shellStore.sidebarOrderWorkspacePath,
		shellStore.sidebarOrderDiscordActive
	).filter((session) => session.id === deletedId || remainingIds.has(session.id));
	const next = nextSessionAfterDelete(deletedId, ordered);
	if (next) {
		await (options.navigate ?? navigateToSession)(next);
		return;
	}
	await (options.createEmpty ?? startNewChat)();
}

export function sessionsSnapshot(): Session[] {
	return [...sessionStore.sessions];
}
