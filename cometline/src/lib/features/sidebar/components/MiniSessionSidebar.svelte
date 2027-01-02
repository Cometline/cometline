<script lang="ts">
	import { Plus, Trash2, X } from '@lucide/svelte';
	import { flip } from 'svelte/animate';
	import type { Session } from '#lib/types.js';
	import {
		createMiniWindowSession,
		navigateMiniToSession
	} from '#lib/features/shell/mini-window-session.js';
	import { createSidebarController } from '#lib/features/sidebar/sidebar-controller.svelte.js';
	import { sessionStore } from '#lib/stores/session.svelte.js';
	import { shellStore } from '#lib/stores/shell.svelte.js';
	import SidebarSearch from '#lib/features/sidebar/components/SidebarSearch.svelte';
	import SidebarConfirmDialog from '#lib/features/sidebar/components/SidebarConfirmDialog.svelte';
	import SessionRow from '#lib/features/sidebar/components/SessionRow.svelte';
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

	let searchInput = $state<HTMLInputElement | null>(null);
	const sidebar = createSidebarController({
		openSession(session) {
			onClose();
			return navigateMiniToSession(session);
		},
		startChat() {
			onClose();
			return createMiniWindowSession();
		}
	});
	const sections = $derived(sidebar.sectionsFor());

	export function focusSearch() {
		searchInput?.focus();
		searchInput?.select();
	}
</script>

<aside class="mini-sidebar" aria-label="Chats">
	<header class="mini-sidebar-header">
		<SidebarSearch bind:searchQuery={sidebar.searchQuery} bind:searchInput {onNewChat} />
		<Tooltip label="Close chats">
			<button type="button" class="close-sidebar" onclick={onClose} aria-label="Close chats">
				<X size={16} stroke-width={2} />
			</button>
		</Tooltip>
	</header>

	<div class="session-list scrollbar-none">
		{#if sections.pinned}
			{@const pinned = sections.pinned}
			<section class="session-section pinned">
				<button
					class="section-header"
					aria-expanded={!pinned.collapsed}
					onclick={pinned.toggle}
				>
					<span>Pinned</span><span>{pinned.sessions.length}</span>
				</button>
				{#if !pinned.collapsed}
					{#each pinned.sessions as session (session.id)}
						<SessionRow
							{session}
							showWorkspaceLabel
							selected={sessionStore.current?.id === session.id}
							deleting={sidebar.deletingID === session.id}
							pinning={sidebar.pinningID === session.id}
							onSelect={() => onSelectSession(session)}
							onDelete={() => void sidebar.removeSession(session)}
							onPin={() => void sidebar.togglePinSession(session)}
							onContextMenu={() => {}}
						/>
					{/each}
				{/if}
			</section>
		{/if}

		{#each sections.workspaces as group (group.workspacePath)}
			<div animate:flip={WORKSPACE_GROUP_FLIP}>
				<section
					class:active={group.workspacePath === shellStore.workspacePath}
					class="session-section"
				>
					<div class="section-header-row">
						<button
							class="section-header"
							aria-expanded={!group.collapsed}
							onclick={group.toggle}
							title={group.workspacePath}
						>
							<span>{group.label}</span>
						</button>
						{#if group.canDelete}
							<button
								type="button"
								class="workspace-add sidebar-action workspace-delete"
								aria-label={`Delete workspace ${group.label}`}
								title={`Delete workspace ${group.label}`}
								onclick={group.requestDelete}
							>
								<Trash2 size={13} stroke-width={1.9} />
							</button>
						{/if}
						<button
							type="button"
							class="workspace-add sidebar-action"
							aria-label={`New chat in ${group.label}`}
							title={`New chat in ${group.label}`}
							onclick={() => onNewChat(group.workspacePath)}
						>
							<Plus size={13} stroke-width={2.2} />
						</button>
						<span class="workspace-count">{group.sessions.length}</span>
					</div>
					{#if !group.collapsed}
						{#each group.sessions as session (session.id)}
							<SessionRow
								{session}
								selected={sessionStore.current?.id === session.id}
								deleting={sidebar.deletingID === session.id}
								pinning={sidebar.pinningID === session.id}
								onSelect={() => onSelectSession(session)}
								onDelete={() => void sidebar.removeSession(session)}
								onPin={() => void sidebar.togglePinSession(session)}
								onContextMenu={() => {}}
							/>
						{/each}
					{/if}
				</section>
			</div>
		{/each}

		{#if sections.discord}
			{@const discord = sections.discord}
			<section class="session-section discord">
				<button
					class="section-header"
					aria-expanded={!discord.collapsed}
					onclick={discord.toggle}
				>
					<span>Discord</span><span>{discord.sessions.length}</span>
				</button>
				{#if !discord.collapsed}
					{#each discord.sessions as session (session.id)}
						<SessionRow
							{session}
							showGatewayLabel
							showPin={false}
							selected={sessionStore.current?.id === session.id}
							deleting={sidebar.deletingID === session.id}
							onSelect={() => onSelectSession(session)}
							onDelete={() => void sidebar.removeSession(session)}
							onPin={() => {}}
							onContextMenu={() => {}}
						/>
					{/each}
				{/if}
			</section>
		{/if}

		{#if sections.isEmpty}
			<p class="session-empty">
				{sidebar.searching ? 'No chats match your search' : 'No chats yet'}
			</p>
		{/if}
	</div>

	<SidebarConfirmDialog {sidebar} />
</aside>

<style>
	.mini-sidebar {
		display: flex;
		flex-direction: column;
		height: 100%;
		background: color-mix(in srgb, var(--panel-bg) 96%, var(--app-bg));
		border-right: 1px solid var(--border-soft);
		box-shadow: 18px 0 46px var(--shadow-alpha-18);
	}

	.mini-sidebar-header {
		display: flex;
		align-items: center;
		gap: var(--space-6);
		padding: var(--space-10);
		border-bottom: 1px solid var(--border-soft);
	}

	.close-sidebar {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		flex: 0 0 auto;
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-8);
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
		gap: var(--space-8);
		overflow-y: auto;
		padding: var(--space-10);
	}

	.session-section {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: var(--space-2);
		border: 1px solid transparent;
		border-radius: var(--radius-9);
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
		gap: var(--space-2);
		min-width: 0;
	}

	.section-header-row .section-header {
		flex: 1;
		width: auto;
	}

	.workspace-add {
		color: var(--text-muted);
	}

	.workspace-count {
		flex-shrink: 0;
		margin-right: var(--space-6);
		padding: var(--space-1) var(--space-5);
		border-radius: var(--radius-pill);
		background: color-mix(in srgb, var(--text-main) 7%, transparent);
		color: var(--text-muted);
		font-size: 11px;
		font-weight: 650;
	}

	.section-header-row:hover .workspace-delete,
	.section-header-row:focus-within .workspace-delete {
		opacity: 1;
	}

	.session-section.pinned {
		background: color-mix(in srgb, var(--pinned-group-color) 10%, transparent);
	}

	.session-section.discord {
		background: color-mix(in srgb, var(--discord-group-color) 10%, transparent);
	}

	.section-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-8);
		width: 100%;
		padding: var(--space-6) var(--space-8);
		border: 0;
		border-radius: var(--radius-7);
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
		padding: var(--space-1) var(--space-5);
		border-radius: var(--radius-pill);
		background: color-mix(in srgb, var(--text-main) 7%, transparent);
		font-size: 11px;
	}

	.session-empty {
		margin: var(--space-18) 0;
		color: var(--text-muted);
		font-size: 12px;
		text-align: center;
	}
</style>
