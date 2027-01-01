<script lang="ts">
	import SettingsSection from './SettingsSection.svelte';
	import SettingsButton from './SettingsButton.svelte';
	import SettingsSearchField from './SettingsSearchField.svelte';
	import { RotateCcw } from '@lucide/svelte';
	import type { ShortcutAction, ShortcutBinding, KeyboardShortcuts } from '#lib/types.js';
	import {
		SHORTCUT_DEFINITIONS,
		shortcutsByCategory,
		formatShortcut,
		captureShortcut,
		commandEnterBinding,
		defaultBindingFor,
		isDefaultBinding
	} from '#lib/keyboard-shortcuts.js';

	let {
		shortcuts,
		onChange
	}: {
		shortcuts: KeyboardShortcuts;
		onChange: (action: ShortcutAction, binding: ShortcutBinding) => void;
	} = $props();

	let editingAction = $state<ShortcutAction | null>(null);
	let filterQuery = $state('');

	const groupedShortcuts = shortcutsByCategory();
	const shortcutCount = SHORTCUT_DEFINITIONS.length;

	const filteredGroups = $derived.by(() => {
		const query = filterQuery.trim().toLowerCase();
		if (!query) return groupedShortcuts;
		return groupedShortcuts
			.map((group) => ({
				...group,
				shortcuts: group.shortcuts.filter((def) => {
					const binding = shortcuts[def.id];
					const haystack = [
						def.label,
						def.id,
						group.category.title,
						group.category.description,
						formatShortcut(binding)
					]
						.join(' ')
						.toLowerCase();
					return haystack.includes(query);
				})
			}))
			.filter((group) => group.shortcuts.length > 0);
	});

	const matchCount = $derived(
		filteredGroups.reduce((count, group) => count + group.shortcuts.length, 0)
	);

	$effect(() => {
		window.electronAPI?.setShortcutCaptureActive?.(Boolean(editingAction));
	});

	$effect(() => {
		if (!editingAction) return;
		const action = editingAction;
		const unsubscribe = window.electronAPI?.onCommandEnter?.((signal) => {
			if (signal.purpose !== 'capture') return;
			onChange(action, commandEnterBinding(signal));
			editingAction = null;
		});
		return () => unsubscribe?.();
	});

	$effect(() => {
		if (!editingAction) return;
		function onKeydown(e: KeyboardEvent) {
			if (e.key === 'Escape') {
				e.preventDefault();
				editingAction = null;
				return;
			}
			const action = editingAction;
			if (!action) return;
			const binding = captureShortcut(e);
			if (!binding) return;
			e.preventDefault();
			e.stopPropagation();
			onChange(action, binding);
			editingAction = null;
		}
		window.addEventListener('keydown', onKeydown, true);
		return () => window.removeEventListener('keydown', onKeydown, true);
	});

	function reset(action: ShortcutAction) {
		const def = SHORTCUT_DEFINITIONS.find((entry) => entry.id === action);
		if (!def) return;
		onChange(action, defaultBindingFor(def));
	}
</script>

<div class="shortcuts-panel settings-panel-frame">
	<div class="settings-panel-body">
		<div class="shortcuts-filter">
			<SettingsSearchField
				label="Filter shortcuts"
				placeholder="Filter shortcuts…"
				bind:value={filterQuery}
			/>
			<span class="shortcuts-filter-count">
				{#if matchCount === shortcutCount}
					{shortcutCount}
				{:else}
					{matchCount} / {shortcutCount}
				{/if}
			</span>
		</div>

		{#if filteredGroups.length === 0}
			<p class="shortcuts-empty">No shortcuts match “{filterQuery.trim()}”.</p>
		{/if}

		{#each filteredGroups as group (group.category.id)}
			<SettingsSection title={group.category.title} description={group.category.description}>
				<div class="shortcuts-list">
					{#each group.shortcuts as def (def.id)}
						{@const binding = shortcuts[def.id]}
						{@const isEditing = editingAction === def.id}
						<div class="shortcut-row" class:editing={isEditing}>
							<span class="shortcut-label">{def.label}</span>

							{#if isEditing}
								<div class="shortcut-capture">
									<span class="capture-hint">Press a key combination…</span>
									<SettingsButton onclick={() => (editingAction = null)}>
										Cancel
									</SettingsButton>
								</div>
							{:else}
								<div class="shortcut-display">
									<kbd>{formatShortcut(binding)}</kbd>
									<SettingsButton onclick={() => (editingAction = def.id)}>
										Change
									</SettingsButton>
									<SettingsButton
										class="icon-only"
										onclick={() => reset(def.id)}
										disabled={isDefaultBinding(def.id, binding)}
										aria-label={`Reset ${def.label} shortcut`}
										title="Reset to default"
									>
										<RotateCcw size={14} />
									</SettingsButton>
								</div>
							{/if}
						</div>
					{/each}
				</div>
			</SettingsSection>
		{/each}
	</div>
</div>

<style>
	.shortcuts-filter {
		display: flex;
		align-items: center;
		gap: var(--space-10);
		margin-bottom: var(--space-16);
	}

	.shortcuts-filter-count {
		flex: 0 0 auto;
		min-width: 3.5rem;
		font-size: 12px;
		font-weight: 650;
		font-variant-numeric: tabular-nums;
		text-align: right;
		color: var(--text-muted);
	}

	.shortcuts-empty {
		margin: 0;
		font-size: 12px;
		color: var(--text-muted);
	}

	.shortcuts-list {
		display: grid;
		gap: 0;
	}

	.shortcut-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-16);
		padding: var(--space-10) 0;
		border: none;
		border-radius: 0;
		background: transparent;
	}

	.shortcut-row + .shortcut-row {
		border-top: 1px solid var(--border-soft);
	}

	.shortcut-row.editing {
		background: var(--accent-alpha-6);
		border-color: var(--accent-alpha-35);
	}

	.shortcut-label {
		font-size: 13px;
		font-weight: 650;
		color: var(--text-main);
	}

	.shortcut-display,
	.shortcut-capture {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		min-width: 0;
	}

	.shortcut-capture {
		gap: var(--space-12);
	}

	kbd {
		display: inline-flex;
		align-items: center;
		min-width: 72px;
		justify-content: center;
		padding: var(--space-5) var(--space-10);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-8);
		background: var(--surface-alpha-90);
		font-family: inherit;
		font-size: 12px;
		font-weight: 650;
		color: var(--text-main);
		box-shadow: 0 1px 0 var(--ink-alpha-5);
	}

	.capture-hint {
		font-size: 12px;
		color: var(--text-muted);
		font-style: italic;
	}

	@media (max-width: 780px) {
		.shortcut-row {
			flex-direction: column;
			align-items: flex-start;
			gap: var(--space-10);
		}
	}
</style>
