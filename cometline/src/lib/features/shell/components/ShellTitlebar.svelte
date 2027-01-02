<script lang="ts">
	import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from '@lucide/svelte';
	import Tooltip from '#lib/components/Tooltip.svelte';
	import TodoRail from '#lib/features/chat/components/TodoRail.svelte';
	import { shellStore } from '#lib/stores/shell.svelte.js';

	let barWidth = $state(0);
	const hideTodo = $derived(barWidth > 0 && barWidth < 720);

	let {
		label,
		renamable,
		titleAttr,
		activeSessionId,
		onRename
	}: {
		label: string;
		renamable: boolean;
		titleAttr: string;
		activeSessionId: string | null;
		onRename: () => void;
	} = $props();
</script>

<header
	class="shell-titlebar"
	aria-label="Window title bar"
	bind:clientWidth={barWidth}
	class:hide-todo={hideTodo}
>
	<div class="shell-titlebar-start">
		<Tooltip
			label={shellStore.sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
			action="toggleSidebar"
		>
			<button
				type="button"
				class="shell-titlebar-btn"
				aria-label={shellStore.sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
				aria-pressed={shellStore.sidebarOpen}
				onclick={() => shellStore.toggleSidebar()}
			>
				{#if shellStore.sidebarOpen}
					<PanelLeftClose size={16} stroke-width={1.8} />
				{:else}
					<PanelLeftOpen size={16} stroke-width={1.8} />
				{/if}
			</button>
		</Tooltip>
		<TodoRail />
	</div>
	{#if label}
		{#if renamable}
			<Tooltip label={titleAttr || label} wrap>
				<button
					type="button"
					class="shell-titlebar-title"
					aria-label={`Rename session: ${label}`}
					ondblclick={onRename}
				>
					{label}
				</button>
			</Tooltip>
		{:else}
			<span class="shell-titlebar-title">{label}</span>
		{/if}
	{/if}
	<div class="shell-titlebar-end">
		<Tooltip
			label={shellStore.workspacePanelOpen ? 'Hide workspace panel' : 'Show workspace panel'}
			action="toggleWorkspacePanel"
		>
			<button
				type="button"
				class="shell-titlebar-btn"
				aria-label={shellStore.workspacePanelOpen
					? 'Hide workspace panel'
					: 'Show workspace panel'}
				aria-pressed={shellStore.workspacePanelOpen}
				disabled={!activeSessionId}
				onclick={() => shellStore.toggleWorkspacePanel()}
			>
				{#if shellStore.workspacePanelOpen}
					<PanelRightClose size={16} stroke-width={1.8} />
				{:else}
					<PanelRightOpen size={16} stroke-width={1.8} />
				{/if}
			</button>
		</Tooltip>
	</div>
</header>

<style>
	.shell-titlebar {
		position: relative;
		flex-shrink: 0;
		height: var(--panel-header-height);
		z-index: 40;
		display: grid;
		/* Side columns never shrink below their controls; the title gives way. */
		grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr);
		column-gap: var(--space-8);
		align-items: center;
		box-sizing: border-box;
		padding: 0 var(--space-10);
		border-bottom: 1px solid color-mix(in srgb, var(--border-soft) 80%, transparent);
		background: transparent;
		-webkit-app-region: drag;
	}

	.shell-titlebar.hide-todo :global(.todo-rail) {
		display: none;
	}

	.shell-titlebar-start,
	.shell-titlebar-end {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		-webkit-app-region: no-drag;
	}

	.shell-titlebar-end {
		grid-column: 3;
		justify-self: end;
	}

	.shell-titlebar > :global(.tooltip-wrap) {
		min-width: 0;
	}

	.shell-titlebar-title {
		min-width: 0;
		max-width: 100%;
		margin: 0;
		padding: 0;
		border: none;
		background: transparent;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--text-muted);
		font: inherit;
		font-size: 12px;
		font-weight: 600;
		letter-spacing: 0.01em;
		line-height: 1.25;
		user-select: none;
		text-align: center;
		cursor: default;
		-webkit-app-region: no-drag;
	}

	.shell-titlebar-btn {
		width: 26px;
		height: 26px;
		display: grid;
		flex-shrink: 0;
		-webkit-app-region: no-drag;
	}

	.shell-titlebar-btn:active:not(:disabled) {
		background: var(--shadow-alpha-7);
	}

	.shell-titlebar-btn:disabled {
		opacity: 0.4;
		cursor: default;
	}
</style>
