<script lang="ts">
	import { page } from '$app/state';
	import { flip } from 'svelte/animate';
	import type { Session } from '#lib/types.js';
	import { sessionStore } from '#lib/stores/session.svelte.js';
	import { reportNewChatStartError, startNewChat } from '#lib/actions/new-chat.js';
	import { navigateToSession } from '#lib/actions/navigate-to-session.js';
	import { sessionDisplayTitle } from '#lib/sessions/session-title.js';
	import { shellStore } from '#lib/stores/shell.svelte.js';
	import { isNarrowViewport } from '#lib/layout/narrow-viewport.js';
	import {
		layoutSessionsForSidebar,
		PINNED_GROUP_KEY,
		DISCORD_GROUP_KEY
	} from '#lib/sessions/group-by-workspace.js';
	import SidebarSearch from '#lib/features/sidebar/components/SidebarSearch.svelte';
	import PinnedGroup from '#lib/features/sidebar/components/PinnedGroup.svelte';
	import DiscordGroup from '#lib/features/sidebar/components/DiscordGroup.svelte';
	import WorkspaceGroup from '#lib/features/sidebar/components/WorkspaceGroup.svelte';
	import ConfirmActionModal from '#lib/components/ConfirmActionModal.svelte';
	import SessionContextMenu from '#lib/features/sidebar/components/SessionContextMenu.svelte';
	import SidebarFooter from '#lib/features/sidebar/components/sidebar/SidebarFooter.svelte';
	import { createSidebarSessionActions } from '#lib/features/sidebar/sidebar-session-actions.svelte.js';
	import { settingsStore } from '#lib/stores/settings.svelte.js';
	import { personaAvatarCache } from '#lib/personas/avatar-cache.svelte.js';
	import { BUILTIN_PERSONAS, resolvePersona } from '#lib/personas/index.js';

	const WORKSPACE_GROUP_FLIP = { duration: 240 };

	let {
		collapsed = false,
		connectionName = 'local',
		onOpenSession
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
	let spaceId = $state('minako');
	let spaceOverrides = $state<
		{ id: string; name: string; avatarPath: string; soulPath: string; createdAt: number }[]
	>([]);
	let searchQuery = $state('');
	let searchInput = $state<HTMLInputElement | null>(null);

	$effect(() => {
		void loadSpaceOverrides();
	});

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
	let spaceSessions = $derived(
		sessionStore.sessions.filter((session) => (session.persona_id || 'minako') === spaceId)
	);
	let incomingId = $derived(neighbor(pullX < 0 ? 'next' : 'prev')?.id ?? '');
	let incomingSessions = $derived(
		sessionStore.sessions.filter((session) => (session.persona_id || 'minako') === incomingId)
	);
	const SWIPE_THRESHOLD = 0.38;
	let pullX = $state(0);
	let swipeSettle: ReturnType<typeof setTimeout> | undefined;
	let listWidth = $state(240);

	function neighbor(direction: 'next' | 'prev') {
		const index = BUILTIN_PERSONAS.findIndex((option) => option.id === spaceId);
		return BUILTIN_PERSONAS[direction === 'next' ? index + 1 : index - 1];
	}

	function onTrackpadSwipe(event: WheelEvent) {
		if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
		const direction = event.deltaX < 0 ? 'next' : 'prev';
		if (!neighbor(direction)) return;
		event.preventDefault();
		const width = event.currentTarget instanceof HTMLElement ? event.currentTarget.clientWidth : listWidth;
		listWidth = width || listWidth;
		pullX = Math.max(-1, Math.min(1, pullX + event.deltaX / listWidth));
		clearTimeout(swipeSettle);
		swipeSettle = setTimeout(() => {
			const landed = neighbor(pullX < 0 ? 'next' : 'prev');
			if (landed && Math.abs(pullX) >= SWIPE_THRESHOLD) chooseSpace(landed.id);
			pullX = 0;
		}, 90);
	}

	async function loadSpaceOverrides() {
		if (!window.electronAPI?.listCustomPersonas) return;
		const listed = await window.electronAPI.listCustomPersonas();
		spaceOverrides = listed.filter((persona) => persona.id === 'minako' || persona.id === 'souma');
	}

	async function chooseSpace(nextSpaceId: string) {
		spaceId = nextSpaceId;
		const current = settingsStore.settings;
		if (!current || current.app.personaId === nextSpaceId) return;
		await settingsStore.save(
			{ ...current, app: { ...current.app, personaId: nextSpaceId } },
			{ runtimeAction: 'reload' }
		);
	}

	let filteredSessions = $derived.by(() => {
		const query = searchQuery.trim().toLowerCase();
		if (!query) return spaceSessions;
		return spaceSessions.filter((session) =>
			sessionDisplayTitle(session.title).toLowerCase().includes(query)
		);
	});
	let sidebarLayout = $derived(
		layoutSessionsForSidebar(filteredSessions, orderWorkspacePath, orderDiscordActive)
	);
	let pinnedSessions = $derived(sidebarLayout.pinnedSessions);
	let groupedSessions = $derived(sidebarLayout.workspaceGroups);
	let discordSessions = $derived(sidebarLayout.discordSessions);
	let discordFirst = $derived(sidebarLayout.discordFirst);
	let hasPinnedSection = $derived(pinnedSessions.length > 0);
	let hasWorkspaceSection = $derived(groupedSessions.length > 0);
	let hasDiscordSection = $derived(discordSessions.length > 0);
	let showDividerAfterPinned = $derived(
		hasPinnedSection && (hasWorkspaceSection || hasDiscordSection)
	);
	let showDividerAfterDiscordFirst = $derived(
		discordFirst && hasDiscordSection && hasWorkspaceSection
	);
	let showDividerBeforeDiscordLast = $derived(
		!discordFirst && hasDiscordSection && hasWorkspaceSection
	);
	let totalSessions = $derived(filteredSessions.length);

	function toggleGroup(path: string) {
		collapsedGroups = { ...collapsedGroups, [path]: !isGroupCollapsed(path) };
	}

	function isGroupCollapsed(path: string): boolean {
		// While searching, force all groups open so matches are always visible.
		if (searchQuery.trim()) return false;
		if (path in collapsedGroups) {
			return Boolean(collapsedGroups[path]);
		}
		return path === DISCORD_GROUP_KEY;
	}
</script>

<aside
	class="sidebar"
	class:pulling={pullX !== 0}
	class:collapsed
	class:modal-open={Boolean(
		actions.pendingDelete || actions.terminalDeleteSession || actions.pendingRename
	)}
	class:context-menu-open={Boolean(actions.contextMenu)}
	aria-hidden={collapsed}
	aria-label="Spaces"
	data-workspace-path={orderWorkspacePath}
	onwheel={onTrackpadSwipe}
	style:--space-tint={spaceId === 'souma' ? '#7f9cf5' : '#f6b7c1'}
>
	<div
		class="sidebar-content"
	>
		<div class="sidebar-titlebar-row">
			<SidebarSearch bind:searchQuery bind:searchInput onNewChat={newChat} />
		</div>

		<div class="session-track">
			<div
				class="session-page"
				class:pulling={pullX !== 0}
				style:transform={pullX === 0 ? undefined : `translateX(${-pullX * 100}%)`}
			>
				{#if pullX > 0}
					<div class="session-list neighbor scrollbar-none" aria-hidden="true">
						{#each incomingSessions as item (item.id)}
							<p>{sessionDisplayTitle(item.title)}</p>
						{/each}
					</div>
				{/if}
				<div class="session-list scrollbar-none" role="region" aria-label="Sessions">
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
			{#if showDividerAfterPinned}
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
			{#if showDividerAfterDiscordFirst}
				<div class="sidebar-section-divider" role="separator" aria-hidden="true"></div>
			{/if}
			{#each groupedSessions as group (group.workspacePath)}
				<div animate:flip={WORKSPACE_GROUP_FLIP}>
					<WorkspaceGroup
						label={group.label}
						workspacePath={group.workspacePath}
						sessions={group.sessions}
						collapsed={isGroupCollapsed(group.workspacePath)}
						active={group.workspacePath === highlightWorkspacePath}
						searchActive={!!searchQuery.trim()}
						{currentSessionId}
						deletingID={actions.deletingID}
						pinningID={actions.pinningID}
						onToggle={() => toggleGroup(group.workspacePath)}
						onNewSession={newChat}
						onSelectSession={selectSession}
						onDeleteSession={actions.removeSession}
						onPinSession={actions.togglePinSession}
						onRenameSession={actions.startRenameSession}
						onSessionContextMenu={actions.openSessionContextMenu}
					/>
				</div>
			{/each}
			{#if showDividerBeforeDiscordLast}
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
			{#if totalSessions === 0}
				<p class="session-empty">
					{searchQuery.trim() ? 'No chats match your search' : 'No chats yet'}
				</p>
			{/if}
				</div>
				{#if pullX < 0}
					<div class="session-list neighbor scrollbar-none" aria-hidden="true">
						{#each incomingSessions as item (item.id)}
							<p>{sessionDisplayTitle(item.title)}</p>
						{/each}
					</div>
				{/if}
			</div>
		</div>

		<div class="space-avatar-slot" data-space-pull={pullX}>
			{#each BUILTIN_PERSONAS as option (option.id)}
				<button
					type="button"
					class="space-avatar-button"
					class:active={option.id === spaceId}
					aria-label={option.label}
					onclick={() => chooseSpace(option.id)}
				>
					<img
						class="space-avatar"
						class:active={option.id === spaceId}
						alt=""
						data-space-avatar={option.id === spaceId ? 'centered' : undefined}
						data-space-id={option.id}
						src={personaAvatarCache.avatarSrcFor(resolvePersona(option.id, spaceOverrides), 96)}
						width={option.id === spaceId ? 16 : 12}
						height={option.id === spaceId ? 16 : 12}
					/>
				</button>
			{/each}
		</div>

		<SidebarFooter />
	</div>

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
		background: var(--sidebar-bg);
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
		padding: 10px 8px;
		padding-left: calc(8px + var(--traffic-light-gutter));
		transition: padding-left var(--duration-fast) var(--ease-smooth);
		-webkit-app-region: drag;
	}

	.session-track {
		flex: 1;
		overflow: hidden;
		min-height: 0;
	}

	.session-page {
		display: flex;
		width: 100%;
		height: 100%;
		transition: transform 280ms cubic-bezier(0.22, 1, 0.36, 1);
	}

	.session-page.pulling {
		transition: none;
	}

	.session-list {
		width: 100%;
		flex: 0 0 100%;
		height: 100%;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 0 8px 12px 8px;
	}

	.session-empty {
		padding: 10px;
		font-size: 12px;
		line-height: 1.4;
		color: var(--text-soft);
		text-align: center;
	}

	.sidebar-section-divider {
		height: 2px;
		margin: 8px 0 6px;
		background: rgba(15, 23, 42, 0.16);
		border-radius: 1px;
		flex-shrink: 0;
	}

	.space-avatar-slot {
		display: flex;
		justify-content: center;
		align-items: center;
		gap: 6px;
		flex-shrink: 0;
		padding: 6px 0 2px;
	}

	.sidebar {
		background:
			linear-gradient(180deg, color-mix(in srgb, var(--space-tint) 28%, transparent), transparent 180px),
			var(--panel-bg, transparent);
		transition: background 280ms ease;
	}

	.space-avatar-button {
		width: 22px;
		height: 22px;
		border: none;
		border-radius: 999px;
		padding: 0;
		background: transparent;
		display: grid;
		place-items: center;
	}

	.space-avatar {
		width: 12px;
		height: 12px;
		border-radius: 999px;
		object-fit: cover;
		opacity: 0.38;
		box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.12);
	}

	.space-avatar.active {
		width: 16px;
		height: 16px;
		opacity: 1;
	}

	@media (prefers-reduced-motion: reduce) {
		.sidebar,
		.sidebar-content {
			transition: none;
		}
	}

	@media (max-width: 900px) {
		.sidebar:not(.collapsed) {
			background: var(--sidebar-overlay-bg);
		}
	}
</style>
