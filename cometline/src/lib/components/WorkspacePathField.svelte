<script lang="ts">
	import SettingsButton from '#lib/features/settings/components/SettingsButton.svelte';
	import { ChevronDown, FolderOpen } from '@lucide/svelte';
	import { tick } from 'svelte';
	import { filterWorkspaceOptions } from '#lib/features/skills/slash-commands.js';
	import { loadWorkspacePaths } from '#lib/workspaces/load-workspace-paths.js';
	import { shellStore } from '#lib/stores/shell.svelte.js';

	let {
		value = $bindable(''),
		placeholder = 'Select a workspace…',
		disabled = false,
		showCurrentShortcut = true
	}: {
		value?: string;
		placeholder?: string;
		disabled?: boolean;
		showCurrentShortcut?: boolean;
	} = $props();

	let panelOpen = $state(false);
	let loading = $state(false);
	let loaded = $state(false);
	let searchQuery = $state('');
	let workspacePaths = $state<string[]>([]);
	let sessionCountByPath = $state(new Map<string, number>());
	let searchInput = $state<HTMLInputElement | null>(null);

	const filteredOptions = $derived(
		filterWorkspaceOptions(searchQuery, workspacePaths, sessionCountByPath)
	);
	const currentWorkspace = $derived(shellStore.workspacePath?.trim() ?? '');

	async function ensurePathsLoaded() {
		if (loaded || loading) return;
		loading = true;
		try {
			const result = await loadWorkspacePaths(currentWorkspace || value.trim() || undefined);
			workspacePaths = result.paths;
			sessionCountByPath = result.sessionCountByPath;
			loaded = true;
		} catch {
			workspacePaths = currentWorkspace ? [currentWorkspace] : [];
			sessionCountByPath = new Map();
			loaded = true;
		} finally {
			loading = false;
		}
	}

	async function togglePanel() {
		if (disabled) return;
		panelOpen = !panelOpen;
		if (!panelOpen) return;
		await tick();
		searchInput?.focus();
		await ensurePathsLoaded();
	}

	async function browseFolder() {
		if (disabled) return;
		const picked = await window.electronAPI?.browseWorkspacePath?.();
		if (!picked) return;
		value = picked;
		panelOpen = false;
	}

	function selectPath(path: string) {
		value = path;
		panelOpen = false;
		searchQuery = '';
	}

	function useCurrentWorkspace() {
		if (!currentWorkspace || disabled) return;
		value = currentWorkspace;
	}

	function handlePanelKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			panelOpen = false;
		}
	}
</script>

<div class="workspace-path-field settings-ui">
	<div class="path-row">
		<input
			type="text"
			{value}
			readonly
			{placeholder}
			{disabled}
			spellcheck="false"
			class="path-input"
			aria-readonly="true"
			onclick={() => void togglePanel()}
		/>
		<SettingsButton
			class="icon-only"
			{disabled}
			aria-expanded={panelOpen}
			aria-label={panelOpen ? 'Hide workspaces' : 'Show workspaces'}
			onclick={() => void togglePanel()}
		>
			<span class="chevron" class:expanded={panelOpen}>
				<ChevronDown size={14} />
			</span>
		</SettingsButton>
	</div>

	{#if showCurrentShortcut && currentWorkspace}
		<div class="workspace-shortcuts">
			<button
				type="button"
				class="current-workspace-link"
				{disabled}
				onclick={useCurrentWorkspace}
			>
				Use current workspace
			</button>
			{#if value.trim()}
				<button
					type="button"
					class="current-workspace-link clear"
					{disabled}
					onclick={() => {
						value = '';
						panelOpen = false;
					}}
				>
					Clear
				</button>
			{/if}
		</div>
	{:else if value.trim()}
		<button
			type="button"
			class="current-workspace-link clear"
			{disabled}
			onclick={() => {
				value = '';
				panelOpen = false;
			}}
		>
			Clear
		</button>
	{/if}

	{#if panelOpen}
		<div
			class="workspace-panel scrollbar-none"
			role="listbox"
			tabindex="-1"
			aria-label="Available workspaces"
			onkeydown={handlePanelKeydown}
		>
			<input
				bind:this={searchInput}
				type="search"
				class="workspace-search"
				placeholder="Filter workspaces…"
				bind:value={searchQuery}
				{disabled}
			/>
			{#if loading && !loaded}
				<p class="workspace-panel-empty">Loading workspaces…</p>
			{:else if filteredOptions.length === 0}
				<p class="workspace-panel-empty">No matching workspaces.</p>
			{:else}
				{#each filteredOptions as option (`${option.kind}:${option.path}:${option.label}`)}
					{#if option.kind === 'workspace'}
						<button
							type="button"
							class="workspace-option"
							role="option"
							aria-selected={value === option.path}
							onclick={() => selectPath(option.path)}
						>
							<span class="workspace-option-label">{option.label}</span>
							<span class="workspace-option-path">{option.description}</span>
						</button>
					{:else}
						<button
							type="button"
							class="workspace-option browse"
							role="option"
							aria-selected={false}
							onclick={() => void browseFolder()}
						>
							<FolderOpen size={13} stroke-width={2} />
							<span class="workspace-option-label">{option.label}</span>
							<span class="workspace-option-path">{option.description}</span>
						</button>
					{/if}
				{/each}
			{/if}
		</div>
	{/if}
</div>

<style>
	.workspace-path-field {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		min-width: 0;
	}

	.path-row {
		display: flex;
		gap: var(--space-8);
		align-items: center;
	}

	.path-input {
		flex: 1;
		min-width: 0;
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-10);
		padding: var(--space-8) var(--space-10);
		font: inherit;
		font-size: 12px;
		background: var(--app-bg);
		color: var(--text-main);
		cursor: pointer;
	}

	.path-input:read-only {
		color: var(--text-muted);
		background: var(--ink-alpha-4);
	}

	.path-input:read-only:not(:disabled):hover {
		border-color: color-mix(in srgb, var(--accent) 24%, var(--border-soft));
	}

	.path-input:focus {
		outline: none;
		border-color: var(--accent-alpha-35);
		box-shadow: 0 0 0 3px var(--accent-alpha-10);
	}

	.path-input:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.chevron {
		display: grid;
		place-items: center;
		transition: transform 140ms ease;
	}

	.chevron.expanded {
		transform: rotate(180deg);
	}

	.workspace-shortcuts {
		display: flex;
		align-items: center;
		gap: var(--space-12);
	}

	.current-workspace-link {
		align-self: flex-start;
		border: none;
		background: transparent;
		padding: 0;
		font-size: 11px;
		font-weight: 600;
		color: var(--accent);
		cursor: pointer;
	}

	.current-workspace-link.clear {
		color: var(--text-muted);
	}

	.current-workspace-link:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.workspace-panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-6);
		padding: var(--space-10);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-12);
		background: var(--panel-bg);
		max-height: 220px;
		overflow-y: auto;
	}

	.workspace-search {
		width: 100%;
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-8);
		padding: var(--space-6) var(--space-8);
		font: inherit;
		font-size: 12px;
		background: var(--app-bg);
		color: var(--text-main);
	}

	.workspace-panel-empty {
		margin: 0;
		padding: var(--space-8) var(--space-4);
		font-size: 12px;
		color: var(--text-muted);
	}

	.workspace-option {
		display: grid;
		gap: var(--space-2);
		width: 100%;
		text-align: left;
		border: 1px solid transparent;
		border-radius: var(--radius-8);
		padding: var(--space-8) var(--space-10);
		background: transparent;
		cursor: pointer;
		transition:
			background 140ms ease,
			border-color 140ms ease;
	}

	.workspace-option:hover {
		background: var(--ink-alpha-5);
		border-color: var(--border-soft);
	}

	.workspace-option.browse {
		display: flex;
		align-items: center;
		gap: var(--space-8);
	}

	.workspace-option-label {
		font-size: 12px;
		font-weight: 600;
		color: var(--text-main);
	}

	.workspace-option-path {
		font-size: 11px;
		color: var(--text-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
