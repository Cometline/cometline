<script lang="ts">
	import { page } from '$app/state';
	import { flip } from 'svelte/animate';
	import type { Session } from '#lib/types.js';
	import { sessionStore } from '#lib/stores/session.svelte.js';
	import { reportNewChatStartError, startNewChat } from '#lib/actions/new-chat.js';
	import { navigateToSession } from '#lib/actions/navigate-to-session.js';
	import { spaceTint } from '#lib/space-id.js';
	import { shellStore } from '#lib/stores/shell.svelte.js';
	import { isNarrowViewport } from '#lib/layout/narrow-viewport.js';
	import SidebarSearch from '#lib/features/sidebar/components/SidebarSearch.svelte';
	import PinnedGroup from '#lib/features/sidebar/components/PinnedGroup.svelte';
	import DiscordGroup from '#lib/features/sidebar/components/DiscordGroup.svelte';
	import WorkspaceGroup from '#lib/features/sidebar/components/WorkspaceGroup.svelte';
	import SidebarConfirmDialog from '#lib/features/sidebar/components/SidebarConfirmDialog.svelte';
	import ConfirmActionModal from '#lib/components/ConfirmActionModal.svelte';
	import SessionContextMenu from '#lib/features/sidebar/components/SessionContextMenu.svelte';
	import SidebarFooter from '#lib/features/sidebar/components/sidebar/SidebarFooter.svelte';
	import { activeSpaceId, switchSpace } from '#lib/actions/switch-space.js';
	import { createSidebarController } from '#lib/features/sidebar/sidebar-controller.svelte.js';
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
	let highlightWorkspacePath = $derived.by(() => {
		const current = sessionStore.current;
		if (current?.pinned) {
			return shellStore.sidebarOrderWorkspacePath;
		}
		return current?.workspace_path ?? shellStore.sidebarOrderWorkspacePath;
	});
	const sidebar = createSidebarController({
		openSession: (session) => navigateToSession(session),
		startChat: () => startNewChat()
	});
	const custom = $derived(settingsStore.settings.app.personas.custom);
	const options = $derived.by(() => {
		const ids = new Set(['orb', ...custom.map(({ id }) => id)]);
		return Array.from(ids, (id) => resolvePersona(id, custom));
	});
	const spaceId = $derived(activeSpaceId());
	const active = $derived(resolvePersona(spaceId, custom));
	const tint = $derived(spaceTint(spaceId, settingsStore.settings.app.personas));
	let searchInput = $state<HTMLInputElement | null>(null);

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
</script>

{#snippet sessionPage(id: string, preview: boolean, left: string, opacity: number)}
	{@const { pinned, workspaces, discord, isEmpty } = sidebar.sectionsFor(id)}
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
		{#if pinned}
			<PinnedGroup
				sessions={pinned.sessions}
				collapsed={pinned.collapsed}
				{currentSessionId}
				deletingID={sidebar.deletingID}
				pinningID={sidebar.pinningID}
				onToggle={pinned.toggle}
				onSelectSession={selectSession}
				onDeleteSession={sidebar.removeSession}
				onPinSession={sidebar.togglePinSession}
				onSessionContextMenu={sidebar.openContextMenu}
			/>
		{/if}
		{#if pinned && (workspaces.length > 0 || discord)}
			<div class="sidebar-section-divider" role="separator" aria-hidden="true"></div>
		{/if}
		{#if discord?.active}
			<DiscordGroup
				sessions={discord.sessions}
				collapsed={discord.collapsed}
				active
				{currentSessionId}
				deletingID={sidebar.deletingID}
				onToggle={discord.toggle}
				onSelectSession={selectSession}
				onDeleteSession={sidebar.removeSession}
				onSessionContextMenu={sidebar.openContextMenu}
			/>
		{/if}
		{#if discord?.active && workspaces.length > 0}
			<div class="sidebar-section-divider" role="separator" aria-hidden="true"></div>
		{/if}
		{#each workspaces as group (group.workspacePath)}
			<div animate:flip={WORKSPACE_GROUP_FLIP}>
				<WorkspaceGroup
					label={group.label}
					workspacePath={group.workspacePath}
					sessions={group.sessions}
					canDelete={group.canDelete}
					collapsed={group.collapsed}
					active={group.workspacePath === highlightWorkspacePath}
					searchActive={sidebar.searching}
					{currentSessionId}
					deletingID={sidebar.deletingID}
					pinningID={sidebar.pinningID}
					onToggle={group.toggle}
					onNewSession={newChat}
					onDeleteWorkspace={group.requestDelete}
					onSelectSession={selectSession}
					onDeleteSession={sidebar.removeSession}
					onPinSession={sidebar.togglePinSession}
					onRenameSession={sidebar.startRename}
					onSessionContextMenu={sidebar.openContextMenu}
				/>
			</div>
		{/each}
		{#if discord && !discord.active && workspaces.length > 0}
			<div class="sidebar-section-divider" role="separator" aria-hidden="true"></div>
		{/if}
		{#if discord && !discord.active}
			<DiscordGroup
				sessions={discord.sessions}
				collapsed={discord.collapsed}
				{currentSessionId}
				deletingID={sidebar.deletingID}
				onToggle={discord.toggle}
				onSelectSession={selectSession}
				onDeleteSession={sidebar.removeSession}
				onSessionContextMenu={sidebar.openContextMenu}
			/>
		{/if}
		{#if isEmpty}
			<p class="session-empty">
				{sidebar.searching ? 'No chats match your search' : 'No chats yet'}
			</p>
		{/if}
	</div>
{/snippet}

<aside
	class={[
		'sidebar',
		{
			collapsed,
			'modal-open': Boolean(sidebar.confirmation || sidebar.renaming),
			'context-menu-open': Boolean(sidebar.contextMenu)
		}
	]}
	aria-hidden={collapsed}
	aria-label="Spaces"
	data-workspace-path={orderWorkspacePath}
	style:--space-tint={tint}
>
	<div class="sidebar-content">
		<div class="sidebar-titlebar-row">
			<SidebarSearch
				bind:searchQuery={sidebar.searchQuery}
				bind:searchInput
				onNewChat={newChat}
			/>
		</div>

		<div class="session-track">
			{@render sessionPage(spaceId, false, '0%', 1)}
		</div>

		<SpacePicker {active} {options} disabled={false} onSelect={(id) => void switchSpace(id)} />
		<SidebarFooter />
	</div>

	<SidebarConfirmDialog {sidebar} />

	<ConfirmActionModal
		open={sidebar.renaming}
		title="Rename session"
		description="Choose a name for this chat."
		confirmLabel="Save"
		confirmTone="accent"
		showInput
		bind:inputValue={sidebar.renameTitle}
		inputPlaceholder="New Chat"
		inputMaxLength={200}
		onCancel={sidebar.cancelRename}
		onConfirm={() => void sidebar.confirmRename()}
	/>

	{#if sidebar.contextMenu}
		{@const menu = sidebar.contextMenu}
		<SessionContextMenu
			session={menu.session}
			x={menu.x}
			y={menu.y}
			onPin={() => sidebar.togglePinSession(menu.session)}
			onRename={() => sidebar.startRename(menu.session)}
			onClose={sidebar.closeContextMenu}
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
