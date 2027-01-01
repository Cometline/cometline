<script lang="ts">
	import { ChevronDown, ChevronRight, Folder, Plus, Trash2 } from '@lucide/svelte';
	import type { Session } from '#lib/types.js';
	import WorkspaceSessionList from '#lib/features/sidebar/components/sidebar/WorkspaceSessionList.svelte';

	let {
		label,
		workspacePath,
		sessions,
		canDelete = false,
		collapsed,
		active = false,
		searchActive = false,
		currentSessionId,
		deletingID,
		pinningID,
		onToggle,
		onNewSession,
		onDeleteWorkspace,
		onSelectSession,
		onDeleteSession,
		onPinSession,
		onRenameSession,
		onSessionContextMenu
	}: {
		label: string;
		workspacePath: string;
		sessions: Session[];
		canDelete?: boolean;
		collapsed: boolean;
		active?: boolean;
		searchActive?: boolean;
		currentSessionId: string | null;
		deletingID: string | null;
		pinningID: string | null;
		onToggle: () => void;
		onNewSession?: (workspacePath: string) => void;
		onDeleteWorkspace?: (workspacePath: string) => void;
		onSelectSession: (session: Session) => void;
		onDeleteSession: (session: Session) => void;
		onPinSession: (session: Session) => void;
		onRenameSession: (session: Session) => void;
		onSessionContextMenu: (session: Session, event: MouseEvent) => void;
	} = $props();
</script>

<div class="workspace-entry">
	<div class="workspace-group" class:active>
		<div class="workspace-header-row">
			<button
				class="workspace-header section-trigger"
				aria-expanded={!collapsed}
				aria-current={active ? 'true' : undefined}
				onclick={onToggle}
				title={workspacePath}
			>
				<span class="workspace-chevron">
					{#if collapsed}
						<ChevronRight size={13} stroke-width={2} />
					{:else}
						<ChevronDown size={13} stroke-width={2} />
					{/if}
				</span>
				<Folder size={13} stroke-width={1.8} class="workspace-folder" />
				<span class="workspace-label">{label}</span>
			</button>
			{#if onDeleteWorkspace && canDelete}
				<button
					type="button"
					class="workspace-add sidebar-action workspace-delete"
					aria-label={`Delete workspace ${label}`}
					title={`Delete workspace ${label}`}
					onclick={() => onDeleteWorkspace(workspacePath)}
				>
					<Trash2 size={13} stroke-width={1.9} />
				</button>
			{/if}
			{#if onNewSession}
				<button
					type="button"
					class="workspace-add sidebar-action"
					aria-label={`New chat in ${label}`}
					title={`New chat in ${label}`}
					onclick={() => onNewSession(workspacePath)}
				>
					<Plus size={13} stroke-width={2.2} />
				</button>
			{/if}
			<span class="workspace-count">{sessions.length}</span>
		</div>

		<WorkspaceSessionList
			{sessions}
			{collapsed}
			{searchActive}
			{currentSessionId}
			{deletingID}
			{pinningID}
			{onSelectSession}
			{onDeleteSession}
			{onPinSession}
			{onRenameSession}
			{onSessionContextMenu}
		/>
	</div>
</div>

<style>
	.workspace-entry {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.workspace-group {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		border-radius: var(--radius-8);
		padding: var(--space-2);
		border: 1px solid transparent;
		transition:
			background var(--duration-fast) var(--ease-smooth),
			border-color var(--duration-fast) var(--ease-smooth),
			box-shadow var(--duration-fast) var(--ease-smooth);
	}

	.workspace-group:not(.active) {
		background: linear-gradient(
			135deg,
			color-mix(
				in srgb,
				var(--workspace-inactive-color, var(--workspace-group-color)) 16%,
				transparent
			),
			color-mix(
				in srgb,
				var(--workspace-inactive-color, var(--workspace-group-color)) 6%,
				transparent
			)
		);
		border-color: color-mix(
			in srgb,
			var(--workspace-inactive-color, var(--workspace-group-color)) 14%,
			transparent
		);
	}

	.workspace-group:not(.active):hover {
		background: linear-gradient(
			135deg,
			color-mix(
				in srgb,
				var(--workspace-inactive-color, var(--workspace-group-color)) 24%,
				transparent
			),
			color-mix(
				in srgb,
				var(--workspace-inactive-color, var(--workspace-group-color)) 9%,
				transparent
			)
		);
	}

	.workspace-group.active {
		background: linear-gradient(
			135deg,
			color-mix(in srgb, var(--hero-composer-glow-color, var(--accent)) 31%, transparent),
			color-mix(in srgb, var(--hero-composer-glow-color, var(--accent)) 12%, transparent)
		);
		border-color: color-mix(
			in srgb,
			var(--hero-composer-glow-color, var(--accent)) 26%,
			transparent
		);
		box-shadow: 0 8px 22px
			color-mix(in srgb, var(--hero-composer-glow-color, var(--accent)) 8%, transparent);
	}

	.workspace-group.active:hover {
		background: linear-gradient(
			135deg,
			color-mix(in srgb, var(--hero-composer-glow-color, var(--accent)) 38%, transparent),
			color-mix(in srgb, var(--hero-composer-glow-color, var(--accent)) 16%, transparent)
		);
	}

	.workspace-group.active .workspace-label {
		color: var(--text-main);
	}

	.workspace-group.active .workspace-chevron,
	.workspace-group.active :global(.workspace-folder) {
		color: var(--hero-composer-glow-color, var(--accent));
	}

	.workspace-header-row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		width: 100%;
		min-width: 0;
	}

	.workspace-header {
		min-width: 0;
		flex: 1;
		padding: var(--space-6) var(--space-4) var(--space-6) var(--space-8);
		color: var(--workspace-inactive-color, var(--workspace-group-color));
	}

	.workspace-group:hover .workspace-header,
	.workspace-group:hover .workspace-add,
	.workspace-header-row:hover .workspace-delete,
	.workspace-header-row:focus-within .workspace-delete {
		color: var(--text-muted);
	}

	.workspace-add {
		color: var(--workspace-inactive-color, var(--workspace-group-color));
	}

	.workspace-header-row:hover .workspace-delete,
	.workspace-header-row:focus-within .workspace-delete {
		opacity: 1;
	}

	.workspace-group.active .workspace-add {
		color: var(--hero-composer-glow-color, var(--accent));
	}

	.workspace-chevron {
		display: grid;
		place-items: center;
		flex-shrink: 0;
		color: var(--workspace-inactive-color, var(--workspace-group-color));
		transition: color var(--duration-fast) var(--ease-smooth);
	}

	.workspace-header :global(.workspace-folder) {
		flex-shrink: 0;
		color: var(--workspace-inactive-color, var(--workspace-group-color));
		transition: color var(--duration-fast) var(--ease-smooth);
	}

	.workspace-label {
		min-width: 0;
		flex: 1;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		transition: color var(--duration-fast) var(--ease-smooth);
	}

	.workspace-count {
		flex-shrink: 0;
		margin-right: var(--space-6);
		font-size: 11px;
		font-weight: 600;
		color: var(--text-soft);
		background: var(--ink-alpha-6);
		border-radius: var(--radius-pill);
		padding: var(--space-1) var(--space-6);
	}
</style>
