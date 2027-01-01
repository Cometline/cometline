<script lang="ts">
	import { page } from '$app/state';
	import { flip } from 'svelte/animate';
	import type { Session } from '#lib/types.js';
	import { sessionStore } from '#lib/stores/session.svelte.js';
	import { reportNewChatStartError, startNewChat } from '#lib/actions/new-chat.js';
	import { navigateToSession } from '#lib/actions/navigate-to-session.js';
	import { spaceSessions } from '#lib/actions/switch-space.js';
	import { spaceTint } from '#lib/space-id.js';
	import { sessionDisplayTitle } from '#lib/sessions/session-title.js';
	import { shellStore } from '#lib/stores/shell.svelte.js';
	import { isNarrowViewport } from '#lib/layout/narrow-viewport.js';
	import {
		layoutSessionsForSidebar,
		PINNED_GROUP_KEY,
		DISCORD_GROUP_KEY,
		workspaceLabel
	} from '#lib/sessions/group-by-workspace.js';
	import SidebarSearch from '#lib/features/sidebar/components/SidebarSearch.svelte';
	import PinnedGroup from '#lib/features/sidebar/components/PinnedGroup.svelte';
	import DiscordGroup from '#lib/features/sidebar/components/DiscordGroup.svelte';
	import WorkspaceGroup from '#lib/features/sidebar/components/WorkspaceGroup.svelte';
	import ConfirmActionModal from '#lib/components/ConfirmActionModal.svelte';
	import SessionContextMenu from '#lib/features/sidebar/components/SessionContextMenu.svelte';
	import SidebarFooter from '#lib/features/sidebar/components/sidebar/SidebarFooter.svelte';
	import { createSidebarSessionActions } from '#lib/features/sidebar/sidebar-session-actions.svelte.js';
	import { activeSpaceId, switchSpace } from '#lib/actions/switch-space.js';
	import { loadWorkspacePaths } from '#lib/workspaces/load-workspace-paths.js';
	import { deleteEmptyWorkspaceRegistration } from '#lib/features/sidebar/delete-empty-workspace.js';
	import { settingsStore } from '#lib/stores/settings.svelte.js';
	import { resolvePersona } from '#lib/personas/index.js';
	import SpacePicker from './sidebar/SpacePicker.svelte';

	const WORKSPACE_GROUP_FLIP = { duration: 240 };

	let {
		collapsed = false
	}: {
		collapsed?: boolean;
		connectionName?: string;
		onOpenSession?: (session: Session) => void;
	} = $props();
	let orderWorkspacePath = $derived(shellStore.sidebarOrderWorkspacePath);
	let orderDiscordActive = $derived(shellStore.sidebarOrderDiscordActive);
	let highlightWorkspacePath = $derived.by(() => {
		const current = sessionStore.current;
		if (current?.pinned) {
			return shellStore.sidebarOrderWorkspacePath;
		}
		return current?.workspace_path ?? shellStore.sidebarOrderWorkspacePath;
	});
	const actions = createSidebarSessionActions();
	const custom = $derived(settingsStore.settings.app.personas.custom);
	const options = $derived.by(() => {
		const ids = new Set(['orb', ...custom.map(({ id }) => id)]);
		return Array.from(ids, (id) => resolvePersona(id, custom));
	});
	const spaceId = $derived(activeSpaceId());
	const active = $derived(resolvePersona(spaceId, custom));
	const tint = $derived(spaceTint(spaceId, settingsStore.settings.app.personas));
	let searchQuery = $state('');
	let searchInput = $state<HTMLInputElement | null>(null);
	let registeredWorkspacePaths = $state<string[]>([]);
	let removedWorkspacePaths = $state<string[]>([]);
	let pendingWorkspaceDelete = $state<string | null>(null);

	export function focusSearch() {
		searchInput?.focus();
		searchInput?.select();
	}

	function closeSidebarIfNarrow() {
		if (isNarrowViewport()) {
			shellStore.closeSidebar();
		}
	}

	async function newChat(workspacePath?: string) {
		try {
			await startNewChat(workspacePath);
			closeSidebarIfNarrow();
		} catch (error) {
			reportNewChatStartError(error);
		}
	}

	function selectSession(session: Session) {
		navigateToSession(session);
		closeSidebarIfNarrow();
	}

	let currentSessionId = $derived(page.params.id ?? null);
	let collapsedGroups = $state<Record<string, boolean>>({});

	function sessionsFor(id: string) {
		const query = searchQuery.trim().toLowerCase();
		const sessions = spaceSessions(id);
		if (!query) return sessions;
		return sessions.filter((session) =>
			sessionDisplayTitle(session.title).toLowerCase().includes(query)
		);
	}

	function toggleGroup(path: string) {
		collapsedGroups = { ...collapsedGroups, [path]: !isGroupCollapsed(path) };
	}

	async function refreshRegisteredWorkspaces() {
		if (!shellStore.workspacePathReceived) return;
		try {
			const result = await loadWorkspacePaths(orderWorkspacePath);
			registeredWorkspacePaths = result.paths;
		} catch {
			registeredWorkspacePaths = [orderWorkspacePath];
		}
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

	function canDeleteWorkspace(workspacePath: string): boolean {
		const sessions = spaceSessions(spaceId);
		return (
			layoutSessionsForSidebar(
				sessions,
				shellStore.workspacePathReceived ? orderWorkspacePath : '',
				orderDiscordActive,
				visibleRegisteredPaths(),
				sessions
			).workspaceGroups.find((group) => group.workspacePath === workspacePath)?.canDelete ??
			false
		);
	}

	function visibleRegisteredPaths(): string[] {
		const removed = new Set(removedWorkspacePaths);
		return registeredWorkspacePaths.filter((path) => !removed.has(path));
	}

	$effect(() => {
		if (!shellStore.workspacePathReceived) return;
		void orderWorkspacePath;
		void refreshRegisteredWorkspaces();
	});

	function isGroupCollapsed(path: string, sessionCount = 1): boolean {
		if (sessionCount === 0) return true;
		if (searchQuery.trim()) return false;
		if (path in collapsedGroups) {
			return Boolean(collapsedGroups[path]);
		}
		return path === DISCORD_GROUP_KEY;
	}
</script>

{#snippet sessionPage(id: string, preview: boolean, left: string, opacity: number)}
	{@const filteredSessions = sessionsFor(id)}
	{@const sidebarLayout = layoutSessionsForSidebar(
		filteredSessions,
		shellStore.workspacePathReceived ? orderWorkspacePath : '',
		orderDiscordActive,
		visibleRegisteredPaths(),
		spaceSessions(id)
	)}
	{@const pinnedSessions = sidebarLayout.pinnedSessions}
	{@const groupedSessions = sidebarLayout.workspaceGroups}
	{@const discordSessions = sidebarLayout.discordSessions}
	{@const discordFirst = sidebarLayout.discordFirst}
	{@const hasPinnedSection = pinnedSessions.length > 0}
	{@const hasWorkspaceSection = groupedSessions.length > 0}
	{@const hasDiscordSection = discordSessions.length > 0}
	<div
		class="session-list scrollbar-none"
		role="region"
		aria-label={preview ? undefined : 'Sessions'}
		aria-hidden={preview ? 'true' : undefined}
		{@attach (node) => {
			node.toggleAttribute('inert', preview);
		}}
		style:left
		style:opacity
	>
		{#if pinnedSessions.length > 0}
			<PinnedGroup
				sessions={pinnedSessions}
				collapsed={isGroupCollapsed(PINNED_GROUP_KEY)}
				{currentSessionId}
				deletingID={actions.deletingID}
				pinningID={actions.pinningID}
				onToggle={() => toggleGroup(PINNED_GROUP_KEY)}
				onSelectSession={selectSession}
				onDeleteSession={actions.removeSession}
				onPinSession={actions.togglePinSession}
				onSessionContextMenu={actions.openSessionContextMenu}
			/>
		{/if}
		{#if hasPinnedSection && (hasWorkspaceSection || hasDiscordSection)}
			<div class="sidebar-section-divider" role="separator" aria-hidden="true"></div>
		{/if}
		{#if discordFirst && discordSessions.length > 0}
			<DiscordGroup
				sessions={discordSessions}
				collapsed={isGroupCollapsed(DISCORD_GROUP_KEY)}
				active
				{currentSessionId}
				deletingID={actions.deletingID}
				onToggle={() => toggleGroup(DISCORD_GROUP_KEY)}
				onSelectSession={selectSession}
				onDeleteSession={actions.removeSession}
				onSessionContextMenu={actions.openSessionContextMenu}
			/>
		{/if}
		{#if discordFirst && hasDiscordSection && hasWorkspaceSection}
			<div class="sidebar-section-divider" role="separator" aria-hidden="true"></div>
		{/if}
		{#each groupedSessions as group (group.workspacePath)}
			<div animate:flip={WORKSPACE_GROUP_FLIP}>
				<WorkspaceGroup
					label={group.label}
					workspacePath={group.workspacePath}
					sessions={group.sessions}
					canDelete={group.canDelete}
					collapsed={isGroupCollapsed(group.workspacePath, group.sessions.length)}
					active={group.workspacePath === highlightWorkspacePath}
					searchActive={!!searchQuery.trim()}
					{currentSessionId}
					deletingID={actions.deletingID}
					pinningID={actions.pinningID}
					onToggle={() => toggleGroup(group.workspacePath)}
					onNewSession={newChat}
					onDeleteWorkspace={requestDeleteWorkspace}
					onSelectSession={selectSession}
					onDeleteSession={actions.removeSession}
					onPinSession={actions.togglePinSession}
					onRenameSession={actions.startRenameSession}
					onSessionContextMenu={actions.openSessionContextMenu}
				/>
			</div>
		{/each}
		{#if !discordFirst && hasDiscordSection && hasWorkspaceSection}
			<div class="sidebar-section-divider" role="separator" aria-hidden="true"></div>
		{/if}
		{#if !discordFirst && discordSessions.length > 0}
			<DiscordGroup
				sessions={discordSessions}
				collapsed={isGroupCollapsed(DISCORD_GROUP_KEY)}
				{currentSessionId}
				deletingID={actions.deletingID}
				onToggle={() => toggleGroup(DISCORD_GROUP_KEY)}
				onSelectSession={selectSession}
				onDeleteSession={actions.removeSession}
				onSessionContextMenu={actions.openSessionContextMenu}
			/>
		{/if}
		{#if filteredSessions.length === 0 && groupedSessions.length === 0}
			<p class="session-empty">
				{searchQuery.trim() ? 'No chats match your search' : 'No chats yet'}
			</p>
		{/if}
	</div>
{/snippet}

<aside
	class={[
		'sidebar',
		{
			collapsed,
			'modal-open': Boolean(
				actions.pendingDelete ||
				actions.terminalDeleteSession ||
				actions.pendingRename ||
				pendingWorkspaceDelete
			),
			'context-menu-open': Boolean(actions.contextMenu)
		}
	]}
	aria-hidden={collapsed}
	aria-label="Spaces"
	data-workspace-path={orderWorkspacePath}
	style:--space-tint={tint}
>
	<div class="sidebar-content">
		<div class="sidebar-titlebar-row">
			<SidebarSearch bind:searchQuery bind:searchInput onNewChat={newChat} />
		</div>

		<div class="session-track">
			{@render sessionPage(spaceId, false, '0%', 1)}
		</div>

		<SpacePicker {active} {options} disabled={false} onSelect={(id) => void switchSpace(id)} />
		<SidebarFooter />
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
		open={Boolean(actions.pendingDelete)}
		title={`Delete "${actions.pendingDelete ? sessionDisplayTitle(actions.pendingDelete.title) : ''}"?`}
		description="This cannot be undone."
		confirmLabel="Delete"
		secondaryLabel="Don't ask again"
		onSecondary={() => void actions.alwaysDeleteWithoutConfirm()}
		onCancel={() => (actions.pendingDelete = null)}
		onConfirm={() => void actions.confirmDelete()}
	/>

	<ConfirmActionModal
		open={Boolean(actions.terminalDeleteSession)}
		title="Delete chat?"
		description="This will terminate this chat's terminal and every program started from it. This cannot be undone."
		confirmLabel="Delete chat"
		onCancel={() => (actions.terminalDeleteSession = null)}
		onConfirm={() => void actions.confirmTerminalDelete()}
	/>

	<ConfirmActionModal
		open={Boolean(actions.pendingRename)}
		title="Rename session"
		description="Choose a name for this chat."
		confirmLabel="Save"
		confirmTone="accent"
		showInput
		bind:inputValue={actions.renameTitle}
		inputPlaceholder="New Chat"
		inputMaxLength={200}
		onCancel={actions.cancelRename}
		onConfirm={() => void actions.confirmRename()}
	/>

	{#if actions.contextMenu}
		{@const menu = actions.contextMenu}
		<SessionContextMenu
			session={menu.session}
			x={menu.x}
			y={menu.y}
			onPin={() => actions.togglePinSession(menu.session)}
			onRename={() => actions.startRenameSession(menu.session)}
			onClose={actions.closeSessionContextMenu}
		/>
	{/if}
</aside>

<style>
	.sidebar {
		position: relative;
		width: var(--active-sidebar-width, var(--sidebar-width));
		flex-shrink: 0;
		display: flex;
		flex-direction: column;
		background: transparent;
		border-right: none;
		padding: 0;
		overflow: hidden;
		transition: width var(--duration-sidebar) var(--ease-smooth);
		view-transition-name: sidebar;
		--workspace-inactive-color: var(--workspace-group-color);
	}

	.sidebar.modal-open {
		overflow: visible;
	}

	.sidebar.context-menu-open {
		z-index: 2;
		overflow: visible;
	}

	.sidebar-content {
		position: relative;
		z-index: 1;
		width: 100%;
		min-width: 0;
		height: 100%;
		display: flex;
		flex-direction: column;
		opacity: 1;
		transform: translateX(0);
		transition:
			opacity var(--duration-sidebar) var(--ease-smooth),
			transform var(--duration-sidebar) var(--ease-smooth);
	}

	.sidebar.collapsed .sidebar-content {
		opacity: 0;
		transform: translateX(-28px);
		pointer-events: none;
	}

	.sidebar-titlebar-row {
		height: var(--titlebar-height);
		width: 100%;
		flex-shrink: 0;
		display: flex;
		align-items: center;
		padding: var(--space-10) var(--space-8);
		padding-left: calc(var(--space-8) + var(--traffic-light-gutter));
		transition: padding-left var(--duration-fast) var(--ease-smooth);
		-webkit-app-region: drag;
	}

	.session-track {
		position: relative;
		flex: 1;
		overflow: hidden;
		min-height: 0;
	}

	.session-list {
		position: absolute;
		top: 0;
		width: 100%;
		height: 100%;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: 0 var(--space-8) var(--space-12) var(--space-8);
	}

	.session-empty {
		padding: var(--space-10);
		font-size: 12px;
		line-height: 1.4;
		color: var(--text-soft);
		text-align: center;
	}

	.sidebar-section-divider {
		height: 2px;
		margin: var(--space-8) 0 var(--space-6);
		background: var(--border-soft);
		border-radius: var(--radius-1);
		flex-shrink: 0;
	}

	@media (prefers-reduced-motion: reduce) {
		.sidebar,
		.sidebar-content {
			transition: none;
		}
	}

	@media (max-width: 900px) {
		.sidebar:not(.collapsed) {
			background:
				linear-gradient(
					180deg,
					color-mix(in srgb, var(--space-tint) 11%, transparent),
					transparent 180px
				),
				var(--sidebar-overlay-bg);
		}
	}
</style>
