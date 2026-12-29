import type { Session } from '#lib/types.js';

export const PINNED_GROUP_KEY = '__pinned__';
export const DISCORD_GROUP_KEY = '__discord__';

export interface WorkspaceSessionGroup {
	workspacePath: string;
	label: string;
	sessions: Session[];
	canDelete: boolean;
}

export interface SidebarSessionLayout {
	pinnedSessions: Session[];
	workspaceGroups: WorkspaceSessionGroup[];
	discordSessions: Session[];
	discordFirst: boolean;
}

export function workspaceLabel(path: string): string {
	const parts = path.split(/[/\\]/).filter(Boolean);
	return parts[parts.length - 1] || path;
}

export function isDiscordSession(session: Session): boolean {
	return session.gateway?.platform === 'discord';
}

export function sortSessionsByRecency(sessions: Session[]): Session[] {
	return [...sessions].sort((a, b) => (b.updated_at ?? 0) - (a.updated_at ?? 0));
}

export function partitionPinnedSessions(sessions: Session[]): {
	pinned: Session[];
	unpinned: Session[];
} {
	const pinned: Session[] = [];
	const unpinned: Session[] = [];
	for (const session of sessions) {
		if (session.pinned) pinned.push(session);
		else unpinned.push(session);
	}
	return { pinned, unpinned };
}

function compareWorkspaceGroups(
	a: WorkspaceSessionGroup,
	b: WorkspaceSessionGroup,
	activeWorkspacePath: string,
	mostRecent: Map<string, number>
): number {
	if (a.workspacePath === activeWorkspacePath) return -1;
	if (b.workspacePath === activeWorkspacePath) return 1;
	const aEmpty = a.sessions.length === 0;
	const bEmpty = b.sessions.length === 0;
	if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
	if (aEmpty && bEmpty) {
		return a.label.localeCompare(b.label) || a.workspacePath.localeCompare(b.workspacePath);
	}
	return (mostRecent.get(b.workspacePath) ?? 0) - (mostRecent.get(a.workspacePath) ?? 0);
}

export function groupSessionsByWorkspace(
	sessions: Session[],
	activeWorkspacePath = '',
	registeredWorkspacePaths: string[] = []
): WorkspaceSessionGroup[] {
	const groups = new Map<string, WorkspaceSessionGroup>();
	const mostRecent = new Map<string, number>();

	const ensureGroup = (path: string) => {
		const clean = path.trim();
		if (!clean || clean === '/') return;
		let group = groups.get(clean);
		if (!group) {
			group = {
				workspacePath: clean,
				label: workspaceLabel(clean),
				sessions: [],
				canDelete: true
			};
			groups.set(clean, group);
		}
	};

	for (const path of registeredWorkspacePaths) ensureGroup(path);
	if (activeWorkspacePath.trim()) ensureGroup(activeWorkspacePath);

	for (const session of sessions) {
		const path = session.workspace_path;
		ensureGroup(path);
		const group = groups.get(path);
		if (!group) continue;
		group.canDelete = false;
		group.sessions.push(session);
		const updatedAt = session.updated_at ?? 0;
		mostRecent.set(path, Math.max(mostRecent.get(path) ?? 0, updatedAt));
	}

	return Array.from(groups.values())
		.map((group) => ({
			...group,
			sessions: sortSessionsByRecency(group.sessions)
		}))
		.sort((a, b) => compareWorkspaceGroups(a, b, activeWorkspacePath, mostRecent));
}

export function layoutSessionsForSidebar(
	sessions: Session[],
	activeWorkspacePath = '',
	discordActive = false,
	registeredWorkspacePaths: string[] = [],
	occupancySessions: Session[] = sessions
): SidebarSessionLayout {
	const desktop = sessions.filter((s) => !isDiscordSession(s));
	const discord = sessions.filter(isDiscordSession);
	const { pinned, unpinned } = partitionPinnedSessions(desktop);
	const occupied = new Set(occupancySessions.map((session) => session.workspace_path));
	return {
		pinnedSessions: sortSessionsByRecency(pinned),
		workspaceGroups: groupSessionsByWorkspace(
			unpinned,
			activeWorkspacePath,
			registeredWorkspacePaths
		).map((group) => ({ ...group, canDelete: !occupied.has(group.workspacePath) })),
		discordSessions: sortSessionsByRecency(discord),
		discordFirst: discordActive && discord.length > 0
	};
}

export function flattenSessionsInSidebarOrder(
	sessions: Session[],
	orderWorkspacePath = '',
	discordActive = false
): Session[] {
	const { pinnedSessions, workspaceGroups, discordSessions, discordFirst } =
		layoutSessionsForSidebar(sessions, orderWorkspacePath, discordActive);
	const workspaceSessions = workspaceGroups.flatMap((group) => group.sessions);
	if (discordFirst) {
		return [...pinnedSessions, ...discordSessions, ...workspaceSessions];
	}
	return [...pinnedSessions, ...workspaceSessions, ...discordSessions];
}

export function gatewaySessionLabel(session: Session): string {
	const ws = workspaceLabel(session.workspace_path);
	const channel = session.gateway?.channel_id ?? '';
	if (!channel) return ws;
	let label = `${ws} · ch:${channel}`;
	const thread = session.gateway?.thread_id?.trim();
	if (thread) {
		label += ` · thread:${thread}`;
	}
	return label;
}
