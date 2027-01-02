import type { Session } from '#lib/types.js';
import {
	CometMindApiError,
	deleteSession,
	deleteWorkspace,
	updateSession
} from '#lib/client/cometmind.js';
import {
	activateAfterSessionDeleted,
	sessionsSnapshot
} from '#lib/actions/activate-after-session-deleted.js';
import { activeSpaceId, spaceSessions } from '#lib/actions/switch-space.js';
import {
	layoutSessionsForSidebar,
	workspaceLabel,
	type WorkspaceSessionGroup
} from '#lib/sessions/group-by-workspace.js';
import { sessionDisplayTitle } from '#lib/sessions/session-title.js';
import { appToastStore } from '#lib/stores/app-toasts.svelte.js';
import { sessionStore } from '#lib/stores/session.svelte.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { shellStore } from '#lib/stores/shell.svelte.js';
import { terminalStore } from '#lib/stores/terminal.svelte.js';
import { loadWorkspacePaths } from '#lib/workspaces/load-workspace-paths.js';

/** How a window replaces the open chat after the sidebar deletes it. */
export interface SidebarNavigation {
	openSession(session: Session): void | Promise<void>;
	startChat(): void | Promise<unknown>;
}

export interface SidebarSection {
	sessions: Session[];
	collapsed: boolean;
	toggle: () => void;
}

export interface SidebarWorkspaceSection extends SidebarSection, WorkspaceSessionGroup {
	requestDelete: () => void;
}

export interface SidebarDiscordSection extends SidebarSection {
	active: boolean;
}

export interface SidebarSections {
	pinned: SidebarSection | null;
	workspaces: SidebarWorkspaceSection[];
	discord: SidebarDiscordSection | null;
	isEmpty: boolean;
}

export type SidebarConfirmation =
	| { kind: 'workspace'; label: string }
	| { kind: 'session'; title: string }
	| { kind: 'terminal' };

export type SidebarContextMenu = { session: Session; x: number; y: number };

type PendingConfirmation =
	| { kind: 'workspace'; workspacePath: string }
	| { kind: 'session' | 'terminal'; session: Session };

const PINNED_KEY = '__pinned__';
const DISCORD_KEY = '__discord__';

async function deleteEmptyWorkspace(workspacePath: string): Promise<boolean> {
	try {
		await deleteWorkspace(workspacePath);
		await window.electronAPI?.removeRecentWorkspacePath?.(workspacePath);
		return true;
	} catch (error) {
		if (error instanceof CometMindApiError && error.status === 409) {
			appToastStore.error('This workspace still has chats, so it was not removed.');
			return false;
		}
		appToastStore.error(error instanceof Error ? error.message : 'Failed to remove workspace');
		return false;
	}
}

export type SidebarController = ReturnType<typeof createSidebarController>;

/** Call during component initialization; workspace loading follows that component's lifetime. */
export function createSidebarController(navigation: SidebarNavigation) {
	let searchQuery = $state('');
	let collapsedGroups = $state.raw<Record<string, boolean>>({});
	let registeredPaths = $state.raw<string[]>([]);
	let removedPaths = $state.raw<string[]>([]);
	let deletingID = $state<string | null>(null);
	let pinningID = $state<string | null>(null);
	let pending = $state.raw<PendingConfirmation | null>(null);
	let contextMenu = $state.raw<SidebarContextMenu | null>(null);
	let pendingRename = $state.raw<Session | null>(null);
	let renameTitle = $state('');

	const query = $derived(searchQuery.trim().toLowerCase());
	// Before the real path arrives the shell holds a placeholder that must stay hidden.
	const orderPath = $derived(
		shellStore.workspacePathReceived ? shellStore.sidebarOrderWorkspacePath : null
	);
	const visiblePaths = $derived(registeredPaths.filter((path) => !removedPaths.includes(path)));
	const activeSections = $derived(buildSections(activeSpaceId()));
	const confirmation = $derived.by<SidebarConfirmation | null>(() => {
		if (!pending) return null;
		if (pending.kind === 'workspace') {
			return { kind: 'workspace', label: workspaceLabel(pending.workspacePath) };
		}
		if (pending.kind === 'session') {
			return { kind: 'session', title: sessionDisplayTitle(pending.session.title) };
		}
		return { kind: 'terminal' };
	});

	$effect(() => {
		if (orderPath !== null) void refreshWorkspaces(orderPath);
	});

	async function refreshWorkspaces(currentPath: string) {
		try {
			registeredPaths = (await loadWorkspacePaths(currentPath)).paths;
		} catch {
			registeredPaths = [currentPath];
		}
	}

	function layout(sessions: Session[], occupancy: Session[]) {
		return layoutSessionsForSidebar(
			sessions,
			orderPath ?? '',
			shellStore.sidebarOrderDiscordActive,
			visiblePaths,
			occupancy
		);
	}

	function isCollapsed(key: string, sessionCount = 1): boolean {
		if (sessionCount === 0) return true;
		if (query) return false;
		return collapsedGroups[key] ?? key === DISCORD_KEY;
	}

	function section(key: string, sessions: Session[]): SidebarSection {
		return {
			sessions,
			collapsed: isCollapsed(key, sessions.length),
			toggle: () => {
				collapsedGroups = { ...collapsedGroups, [key]: !isCollapsed(key) };
			}
		};
	}

	function buildSections(spaceId: string): SidebarSections {
		const all = spaceSessions(spaceId);
		const filtered = query
			? all.filter((session) =>
					sessionDisplayTitle(session.title).toLowerCase().includes(query)
				)
			: all;
		const { pinnedSessions, workspaceGroups, discordSessions, discordFirst } = layout(
			filtered,
			all
		);
		return {
			pinned: pinnedSessions.length > 0 ? section(PINNED_KEY, pinnedSessions) : null,
			workspaces: workspaceGroups.map((group) => ({
				...group,
				...section(group.workspacePath, group.sessions),
				requestDelete: () => requestDeleteWorkspace(group.workspacePath)
			})),
			discord:
				discordSessions.length > 0
					? { ...section(DISCORD_KEY, discordSessions), active: discordFirst }
					: null,
			isEmpty: filtered.length === 0 && workspaceGroups.length === 0
		};
	}

	/** Sections for a space; defaults to the active one. Other ids serve preview pages. */
	function sectionsFor(spaceId: string = activeSpaceId()): SidebarSections {
		return spaceId === activeSpaceId() ? activeSections : buildSections(spaceId);
	}

	function canDeleteWorkspace(workspacePath: string): boolean {
		const sessions = spaceSessions(activeSpaceId());
		return (
			layout(sessions, sessions).workspaceGroups.find(
				(group) => group.workspacePath === workspacePath
			)?.canDelete ?? false
		);
	}

	function requestDeleteWorkspace(workspacePath: string) {
		if (canDeleteWorkspace(workspacePath)) pending = { kind: 'workspace', workspacePath };
	}

	async function removeWorkspace(workspacePath: string) {
		if (!workspacePath || !canDeleteWorkspace(workspacePath)) return;
		if (await deleteEmptyWorkspace(workspacePath)) {
			removedPaths = [...removedPaths, workspacePath];
		} else if (orderPath !== null) {
			await refreshWorkspaces(orderPath);
		}
	}

	async function togglePinSession(session: Session) {
		pinningID = session.id;
		try {
			const updated = await updateSession(session.id, { pinned: !session.pinned });
			sessionStore.updateSession(updated);
		} finally {
			pinningID = null;
		}
	}

	async function removeSession(session: Session) {
		if (terminalStore.isRunning(session.id)) {
			pending = { kind: 'terminal', session };
			return;
		}
		if (terminalStore.hasTerminal(session.id)) await terminalStore.remove(session.id);
		if (settingsStore.settings.app.confirmBeforeDeletingChats) {
			pending = { kind: 'session', session };
			return;
		}
		await deleteSelectedSession(session);
	}

	async function deleteSelectedSession(session: Session) {
		deletingID = session.id;
		try {
			const wasCurrent = sessionStore.current?.id === session.id;
			const before = sessionsSnapshot();
			await deleteSession(session.id);
			shellStore.clearWorkspacePanelForSession(session.id);
			sessionStore.removeSession(session.id);
			if (wasCurrent) {
				await activateAfterSessionDeleted(session.id, before, {
					navigate: (next) => navigation.openSession(next),
					createEmpty: async () => navigation.startChat()
				});
			}
		} finally {
			deletingID = null;
		}
	}

	async function confirm() {
		const target = pending;
		if (!target) return;
		pending = null;
		if (target.kind === 'workspace') {
			await removeWorkspace(target.workspacePath);
			return;
		}
		if (target.kind === 'terminal') await terminalStore.remove(target.session.id);
		await deleteSelectedSession(target.session);
	}

	async function confirmWithoutAskingAgain() {
		// Persist preference in the background — don't block delete on settings IPC.
		void settingsStore.savePreferences({ confirmBeforeDeletingChats: false }).catch(() => {});
		await confirm();
	}

	function cancel() {
		pending = null;
	}

	function openContextMenu(session: Session, event: MouseEvent) {
		contextMenu = { session, x: event.clientX, y: event.clientY };
	}

	function closeContextMenu() {
		contextMenu = null;
	}

	function startRename(session: Session) {
		renameTitle = session.title || '';
		pendingRename = session;
	}

	function cancelRename() {
		pendingRename = null;
	}

	async function confirmRename() {
		if (!pendingRename) return;
		const updated = await updateSession(pendingRename.id, { title: renameTitle.trim() });
		sessionStore.updateSession(updated);
		pendingRename = null;
	}

	return {
		get searchQuery() {
			return searchQuery;
		},
		set searchQuery(value: string) {
			searchQuery = value;
		},
		get searching() {
			return query !== '';
		},
		get deletingID() {
			return deletingID;
		},
		get pinningID() {
			return pinningID;
		},
		get confirmation() {
			return confirmation;
		},
		get contextMenu() {
			return contextMenu;
		},
		get renaming() {
			return pendingRename !== null;
		},
		get renameTitle() {
			return renameTitle;
		},
		set renameTitle(value: string) {
			renameTitle = value;
		},
		sectionsFor,
		togglePinSession,
		removeSession,
		confirm,
		confirmWithoutAskingAgain,
		cancel,
		openContextMenu,
		closeContextMenu,
		startRename,
		cancelRename,
		confirmRename
	};
}
