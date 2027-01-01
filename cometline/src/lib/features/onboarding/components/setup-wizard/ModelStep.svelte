<script lang="ts">
	import { Check, LoaderCircle, Search } from '@lucide/svelte';
	import type { ProviderConfig } from '#lib/types.js';
	import { modelFetchLabel } from '#lib/features/settings/model-fetch-retry.js';
	import type { ModelFetchStatus } from '#lib/stores/settings.svelte.js';
	import { providerLabel } from '#lib/features/onboarding/setup-wizard.js';
	import ProviderTabs from './ProviderTabs.svelte';
	import StepIntro from './StepIntro.svelte';

	let {
		providers,
		activeProviderId,
		provider,
		filteredModels,
		modelFilter = $bindable(),
		canFetch,
		fetchStatus,
		onShowProvider,
		onFetchModels,
		onSelectModel
	}: {
		providers: ProviderConfig[];
		activeProviderId: string;
		provider: ProviderConfig | undefined;
		filteredModels: string[];
		modelFilter: string;
		canFetch: (provider: ProviderConfig) => boolean;
		fetchStatus: ModelFetchStatus | undefined;
		onShowProvider: (id: string) => void;
		onFetchModels: () => void;
		onSelectModel: (model: string) => void;
	} = $props();
</script>

{#snippet selectionBadge(tab: ProviderConfig)}
	{#if tab.enabledModels.length > 0}<span class="selection-count">{tab.enabledModels.length}</span
		>{/if}
{/snippet}

<ProviderTabs {providers} {activeProviderId} onSelect={onShowProvider} badge={selectionBadge} />
{#if provider}
	<StepIntro>
		Choose one or more models for {providerLabel(provider)}. The first selected model is used by
		default for this provider.
	</StepIntro>
	<div class="fetch-row">
		<button class="fetch-btn" onclick={onFetchModels} disabled={!canFetch(provider)}>
			{#if fetchStatus?.fetching}<LoaderCircle size={14} class="spin" />{/if}
			{modelFetchLabel(fetchStatus?.attempt ?? 0)}
		</button>
		{#if provider.models.length > 0}
			<span class="fetch-hint">{provider.models.length} models available</span>
		{/if}
	</div>
	{#if fetchStatus?.failure}
		<p class="fetch-error" role="alert">
			Could not fetch models: {fetchStatus.failure.message}
			{#if fetchStatus.failure.attempts > 1}(stopped after {fetchStatus.failure.attempts} attempts){/if}.
		</p>
	{/if}
	{#if provider.models.length > 0}
		<label class="model-search">
			<Search size={14} />
			<span class="sr-only">Filter models</span>
			<input type="search" placeholder="Filter models" bind:value={modelFilter} />
		</label>
		<div class="model-list scrollbar-none">
			{#each filteredModels as model (model)}
				<button
					class="model-option"
					class:selected={provider.enabledModels.includes(model)}
					onclick={() => onSelectModel(model)}
				>
					<span>{model}</span>
					{#if provider.enabledModels.includes(model)}
						<Check size={14} />
					{/if}
				</button>
			{:else}
				<p class="empty-models">No models match “{modelFilter}”.</p>
			{/each}
		</div>
	{/if}
{/if}

<style>
	.selection-count {
		display: grid;
		place-items: center;
		min-width: 16px;
		height: 16px;
		padding: 0 var(--space-4);
		border-radius: var(--radius-pill);
		background: var(--accent-alpha-10);
		font-size: 9px;
	}

	.fetch-row {
		display: flex;
		align-items: center;
		gap: var(--space-12);
		margin-bottom: var(--space-14);
	}

	.fetch-btn {
		display: flex;
		align-items: center;
		gap: var(--space-6);
		padding: var(--space-8) var(--space-14);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-8);
		background: var(--panel-bg);
		color: var(--text-main);
		font: inherit;
		font-size: 13px;
		font-weight: 600;
		cursor: pointer;
	}

	.fetch-btn:hover:not(:disabled) {
		border-color: var(--accent);
	}

	.fetch-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.fetch-hint {
		font-size: 12px;
		color: var(--text-muted);
	}

	.fetch-error {
		margin: 0;
		font-size: 12px;
		color: var(--status-error);
	}

	.model-search {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		margin-bottom: var(--space-10);
		padding: var(--space-8) var(--space-10);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-8);
		color: var(--text-muted);
	}

	.model-search:focus-within {
		border-color: var(--accent);
		box-shadow: 0 0 0 2px var(--accent-alpha-12);
	}

	.model-search input {
		min-width: 0;
		flex: 1;
		border: 0;
		outline: 0;
		background: transparent;
		color: var(--text-main);
		font: inherit;
		font-size: 12px;
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}

	.model-list {
		display: grid;
		gap: var(--space-6);
		margin-bottom: var(--space-16);
		max-height: 220px;
		overflow-y: auto;
	}

	.model-option {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-10);
		padding: var(--space-9) var(--space-12);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-8);
		background: var(--panel-bg);
		cursor: pointer;
		font: inherit;
		font-size: 12px;
		color: var(--text-main);
		text-align: left;
	}

	.model-option:hover {
		border-color: var(--accent-alpha-30);
	}

	.model-option.selected {
		border-color: var(--accent);
		box-shadow: 0 0 0 2px var(--accent-alpha-12);
	}

	.empty-models {
		margin: var(--space-10) 0;
		color: var(--text-muted);
		font-size: 12px;
		text-align: center;
	}
</style>
