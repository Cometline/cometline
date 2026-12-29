<script lang="ts">
	import { Plus, Trash2, X } from '@lucide/svelte';
	import { flip } from 'svelte/animate';
	import type { Session } from '#lib/types.js';
	import { deleteSession, updateSession } from '#lib/client/cometmind.js';
	import { loadWorkspacePaths } from '#lib/workspaces/load-workspace-paths.js';
	import { workspacePathReady } from '#lib/stores/shell/workspace-paths.svelte.js';
	import { deleteEmptyWorkspaceRegistration } from '#lib/features/sidebar/delete-empty-workspace.js';
	import {
		createMiniWindowSession,
		navigateMiniToSession
	} from '#lib/features/shell/mini-window-session.js';
	import {
		activateAfterSessionDeleted,
		sessionsSnapshot
	} from '#lib/actions/activate-after-session-deleted.js';
	import { sessionStore } from '#lib/stores/session.svelte.js';
	import { shellStore } from '#lib/stores/shell.svelte.js';
	import { settingsStore } from '#lib/stores/settings.svelte.js';
	import { terminalStore } from '#lib/stores/terminal.svelte.js';
	import { sessionDisplayTitle } from '#lib/sessions/session-title.js';
	import {
		layoutSessionsForSidebar,
		PINNED_GROUP_KEY,
		DISCORD_GROUP_KEY,
		isDiscordSession,
		workspaceLabel
	} from '#lib/sessions/group-by-workspace.js';
	import SidebarSearch from '#lib/features/sidebar/components/SidebarSearch.svelte';
	import SessionRow from '#lib/features/sidebar/components/SessionRow.svelte';
	import ConfirmActionModal from '#lib/components/ConfirmActionModal.svelte';
	import Tooltip from '#lib/components/Tooltip.svelte';

	const WORKSPACE_GROUP_FLIP = { duration: 240 };

	let {
		onClose,
		onSelectSession,
		onNewChat
	}: {
		onClose: () => void;
		onSelectSession: (session: Session) => void;
		onNewChat: (workspacePath?: string) => void;
	} = $props();

	let searchQuery = $state('');
	let searchInput = $state<HTMLInputElement | null>(null);
	let collapsedGroups = $state<Record<string, boolean>>({});
	let deletingID = $state<string | null>(null);
	let pinningID = $state<string | null>(null);
	let pendingDelete = $state<Session | null>(null);
	let registeredWorkspacePaths = $state<string[]>([]);
	let removedWorkspacePaths = $state<string[]>([]);
	let pendingWorkspaceDelete = $state<string | null>(null);
	let terminalDeleteSession = $state<Session | null>(null);
	let filteredSessions = $derived.by(() => {
		const query = searchQuery.trim().toLowerCase();
		if (!query) return sessionStore.sessions;
		return sessionStore.sessions.filter((session) =>
			sessionDisplayTitle(session.title).toLowerCase().includes(query)
		);
	});
	let sidebarLayout = $derived(
		layoutSessionsForSidebar(
			filteredSessions,
			workspacePathReady(shellStore.sidebarOrderWorkspacePath)
				? shellStore.sidebarOrderWorkspacePath
				: '',
			shellStore.sidebarOrderDiscordActive,
			visibleRegisteredPaths(),
			sessionStore.sessions
		)
	);
	let totalSessions = $derived(filteredSessions.length);

	function visibleRegisteredPaths(): string[] {
		const removed = new Set(removedWorkspacePaths);
		return registeredWorkspacePaths.filter((path) => !removed.has(path));
	}

	async function refreshRegisteredWorkspaces() {
		const currentPath = shellStore.sidebarOrderWorkspacePath;
		if (!workspacePathReady(currentPath)) return;
		try {
			const result = await loadWorkspacePaths(currentPath);
			registeredWorkspacePaths = result.paths;
		} catch {
			registeredWorkspacePaths = [currentPath];
		}
	}

	function canDeleteWorkspace(workspacePath: string): boolean {
		return (
			sidebarLayout.workspaceGroups.find((item) => item.workspacePath === workspacePath)
				?.canDelete ?? false
		);
	}

	function requestDeleteWorkspace(workspacePath: string) {
		if (!canDeleteWorkspace(workspacePath)) return;
		pendingWorkspaceDelete = workspacePath;
	}

	async function confirmDeleteWorkspace() {
		const workspacePath = pendingWorkspaceDelete;
		pendingWorkspaceDelete = null;
		if (!workspacePath || !canDeleteWorkspace(workspacePath)) return;
		const removed = await deleteEmptyWorkspaceRegistration(workspacePath);
		if (!removed) {
			await refreshRegisteredWorkspaces();
			return;
		}
		removedWorkspacePaths = [...removedWorkspacePaths, workspacePath];
		registeredWorkspacePaths = registeredWorkspacePaths.filter(
			(path) => path !== workspacePath
		);
	}

	$effect(() => {
		if (!workspacePathReady(shellStore.sidebarOrderWorkspacePath)) return;
		void refreshRegisteredWorkspaces();
	});

	function isCollapsed(key: string, sessionCount = 1) {
		if (sessionCount === 0) return true;
		if (searchQuery.trim()) return false;
		if (key in collapsedGroups) return Boolean(collapsedGroups[key]);
		return key === DISCORD_GROUP_KEY;
	}

	function toggleGroup(key: string) {
		collapsedGroups = { ...collapsedGroups, [key]: !isCollapsed(key) };
	}

	function selectSession(session: Session) {
		onSelectSession(session);
	}

	function newChatInWorkspace(workspacePath: string) {
		onNewChat(workspacePath);
	}

	export function focusSearch() {
		searchInput?.focus();
		searchInput?.select();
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
			terminalDeleteSession = session;
			return;
		}
		if (terminalStore.hasTerminal(session.id)) await terminalStore.remove(session.id);
		if (settingsStore.settings.app.confirmBeforeDeletingChats) {
			pendingDelete = session;
			return;
		}
		await deleteSelectedSession(session);
	}

	async function confirmTerminalDelete() {
		const session = terminalDeleteSession;
		if (!session) return;
		terminalDeleteSession = null;
		await terminalStore.remove(session.id);
		await deleteSelectedSession(session);
	}

	async function confirmDelete() {
		if (!pendingDelete) return;
		const session = pendingDelete;
		pendingDelete = null;
		await deleteSelectedSession(session);
	}

	async function alwaysDeleteWithoutConfirm() {
		void settingsStore.saveConfirmBeforeDeletingChats(false).catch(() => {});
		await confirmDelete();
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
				onClose();
				await activateAfterSessionDeleted(session.id, before, {
					navigate: (next) => navigateMiniToSession(next),
					createEmpty: () => createMiniWindowSession()
				});
			}
		} finally {
			deletingID = null;
		}
	}
</script>

<aside class="mini-sidebar" aria-label="Chats">
	<header class="mini-sidebar-header">
		<SidebarSearch bind:searchQuery bind:searchInput {onNewChat} />
		<Tooltip label="Close chats">
			<button type="button" class="close-sidebar" onclick={onClose} aria-label="Close chats">
				<X size={16} stroke-width={2} />
			</button>
		</Tooltip>
	</header>

	<div class="session-list scrollbar-none">
		{#if sidebarLayout.pinnedSessions.length > 0}
			<section class="session-section pinned">
				<button
					class="section-header"
					aria-expanded={!isCollapsed(PINNED_GROUP_KEY)}
					onclick={() => toggleGroup(PINNED_GROUP_KEY)}
				>
					<span>Pinned</span><span>{sidebarLayout.pinnedSessions.length}</span>
				</button>
				{#if !isCollapsed(PINNED_GROUP_KEY)}
					{#each sidebarLayout.pinnedSessions as session (session.id)}
						<SessionRow
							{session}
							showWorkspaceLabel
							selected={sessionStore.current?.id === session.id}
							deleting={deletingID === session.id}
							pinning={pinningID === session.id}
							onSelect={() => selectSession(session)}
							onDelete={() => void removeSession(session)}
							onPin={() => void togglePinSession(session)}
							onContextMenu={() => {}}
						/>
					{/each}
				{/if}
			</section>
		{/if}

		{#each sidebarLayout.workspaceGroups as group (group.workspacePath)}
			<div animate:flip={WORKSPACE_GROUP_FLIP}>
				<section
					class:active={group.workspacePath === shellStore.workspacePath}
					class="session-section"
				>
					<div class="section-header-row">
						<button
							class="section-header"
							aria-expanded={!isCollapsed(group.workspacePath, group.sessions.length)}
							onclick={() => toggleGroup(group.workspacePath)}
							title={group.workspacePath}
						>
							<span>{group.label}</span>
						</button>
						{#if group.canDelete}
							<button
								type="button"
								class="workspace-add workspace-delete"
								aria-label={`Delete workspace ${group.label}`}
								title={`Delete workspace ${group.label}`}
								onclick={() => requestDeleteWorkspace(group.workspacePath)}
							>
								<Trash2 size={13} stroke-width={1.9} />
							</button>
						{/if}
						<button
							type="button"
							class="workspace-add"
							aria-label={`New chat in ${group.label}`}
							title={`New chat in ${group.label}`}
							onclick={() => newChatInWorkspace(group.workspacePath)}
						>
							<Plus size={13} stroke-width={2.2} />
						</button>
						<span class="workspace-count">{group.sessions.length}</span>
					</div>
					{#if !isCollapsed(group.workspacePath, group.sessions.length)}
						{#each group.sessions as session (session.id)}
							<SessionRow
								{session}
								selected={sessionStore.current?.id === session.id}
								deleting={deletingID === session.id}
								pinning={pinningID === session.id}
								onSelect={() => selectSession(session)}
								onDelete={() => void removeSession(session)}
								onPin={() => void togglePinSession(session)}
								onContextMenu={() => {}}
							/>
						{/each}
					{/if}
				</section>
			</div>
		{/each}

		{#if sidebarLayout.discordSessions.length > 0}
			<section class="session-section discord">
				<button
					class="section-header"
					aria-expanded={!isCollapsed(DISCORD_GROUP_KEY)}
					onclick={() => toggleGroup(DISCORD_GROUP_KEY)}
				>
					<span>Discord</span><span>{sidebarLayout.discordSessions.length}</span>
				</button>
				{#if !isCollapsed(DISCORD_GROUP_KEY)}
					{#each sidebarLayout.discordSessions as session (session.id)}
						<SessionRow
							{session}
							showGatewayLabel={isDiscordSession(session)}
							showPin={false}
							selected={sessionStore.current?.id === session.id}
							deleting={deletingID === session.id}
							onSelect={() => selectSession(session)}
							onDelete={() => void removeSession(session)}
							onPin={() => {}}
							onContextMenu={() => {}}
						/>
					{/each}
				{/if}
			</section>
		{/if}

		{#if totalSessions === 0 && sidebarLayout.workspaceGroups.length === 0}
			<p class="session-empty">
				{searchQuery.trim() ? 'No chats match your search' : 'No chats yet'}
			</p>
		{/if}
	</div>

	<ConfirmActionModal
		open={Boolean(pendingWorkspaceDelete)}
		title={`Remove ${pendingWorkspaceDelete ? workspaceLabel(pendingWorkspaceDelete) : ''}?`}
		description="This removes the empty workspace from the sidebar. It does not delete files on disk."
		confirmLabel="Remove"
		onCancel={() => (pendingWorkspaceDelete = null)}
		onConfirm={() => void confirmDeleteWorkspace()}
	/>

	<ConfirmActionModal
		open={Boolean(pendingDelete)}
		title={`Delete "${pendingDelete ? sessionDisplayTitle(pendingDelete.title) : ''}"?`}
		description="This cannot be undone."
		confirmLabel="Delete"
		secondaryLabel="Don't ask again"
		onSecondary={() => void alwaysDeleteWithoutConfirm()}
		onCancel={() => (pendingDelete = null)}
		onConfirm={() => void confirmDelete()}
	/>

	<ConfirmActionModal
		open={Boolean(terminalDeleteSession)}
		title="Delete chat?"
		description="This will terminate this chat's terminal and every program started from it. This cannot be undone."
		confirmLabel="Delete chat"
		onCancel={() => (terminalDeleteSession = null)}
		onConfirm={() => void confirmTerminalDelete()}
	/>
</aside>

<style>
	.mini-sidebar {
		display: flex;
		flex-direction: column;
		height: 100%;
		background: color-mix(in srgb, var(--panel-bg) 96%, var(--app-bg));
		border-right: 1px solid var(--border-soft);
		box-shadow: 18px 0 46px rgba(0, 0, 0, 0.18);
	}

	.mini-sidebar-header {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 10px;
		border-bottom: 1px solid var(--border-soft);
	}

	.close-sidebar {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		flex: 0 0 auto;
		border: 1px solid var(--border-soft);
		border-radius: 8px;
		background: transparent;
		color: var(--text-muted);
		cursor: pointer;
	}

	.close-sidebar:hover {
		color: var(--text-main);
		background: color-mix(in srgb, var(--text-main) 6%, transparent);
	}

	.session-list {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 8px;
		overflow-y: auto;
		padding: 10px;
	}

	.session-section {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 2px;
		border: 1px solid transparent;
		border-radius: 9px;
		background: color-mix(
			in srgb,
			var(--workspace-inactive-color, var(--workspace-group-color)) 8%,
			transparent
		);
	}

	.session-section.active {
		border-color: color-mix(
			in srgb,
			var(--hero-composer-glow-color, var(--accent)) 28%,
			transparent
		);
		background: color-mix(
			in srgb,
			var(--hero-composer-glow-color, var(--accent)) 12%,
			transparent
		);
	}

	.section-header-row {
		display: flex;
		align-items: center;
		gap: 2px;
		min-width: 0;
	}

	.section-header-row .section-header {
		flex: 1;
		width: auto;
	}

	.workspace-add {
		display: grid;
		place-items: center;
		flex-shrink: 0;
		width: 18px;
		height: 18px;
		padding: 0;
		border: none;
		border-radius: 5px;
		background: transparent;
		color: var(--text-muted);
		cursor: pointer;
	}

	.workspace-add:hover {
		background: rgba(15, 23, 42, 0.08);
		color: var(--text-main);
	}

	.workspace-count {
		flex-shrink: 0;
		margin-right: 6px;
		padding: 1px 5px;
		border-radius: 999px;
		background: color-mix(in srgb, var(--text-main) 7%, transparent);
		color: var(--text-muted);
		font-size: 11px;
		font-weight: 650;
	}

	.workspace-delete {
		opacity: 0;
	}

	.section-header-row:hover .workspace-delete,
	.section-header-row:focus-within .workspace-delete {
		opacity: 1;
	}

	.workspace-delete:hover {
		background: rgba(180, 35, 24, 0.08);
		color: var(--status-error);
	}

	.session-section.pinned {
		background: color-mix(
			in srgb,
			var(--pinned-group-color, var(--pinned-group-color)) 10%,
			transparent
		);
	}

	.session-section.discord {
		background: color-mix(
			in srgb,
			var(--discord-group-color, var(--discord-group-color)) 10%,
			transparent
		);
	}

	.section-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		width: 100%;
		padding: 6px 8px;
		border: 0;
		border-radius: 7px;
		background: transparent;
		color: var(--text-muted);
		font-size: 11px;
		font-weight: 650;
		letter-spacing: 0.04em;
		text-align: left;
		text-transform: uppercase;
		cursor: pointer;
	}

	.section-header > span:last-child:not(:first-child) {
		padding: 1px 5px;
		border-radius: 999px;
		background: color-mix(in srgb, var(--text-main) 7%, transparent);
		font-size: 11px;
	}

	.session-empty {
		margin: 18px 0;
		color: var(--text-muted);
		font-size: 12px;
		text-align: center;
	}
</style>
