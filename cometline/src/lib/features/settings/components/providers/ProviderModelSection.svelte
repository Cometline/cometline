<script lang="ts">
	import SettingsSection from '../SettingsSection.svelte';
	import { LoaderCircle, X } from '@lucide/svelte';
	import type { ProviderConfig } from '#lib/types.js';
	import { modelFetchLabel } from '#lib/features/settings/model-fetch-retry.js';
	import { modelStore } from '#lib/stores/model.svelte.js';
	import { settingsStore } from '#lib/stores/settings.svelte.js';
	import ModelRow from '../ModelRow.svelte';
	import OllamaProviderPanel from '../OllamaProviderPanel.svelte';
	import SettingsButton from '../SettingsButton.svelte';

	let {
		provider,
		modelSearch = $bindable(''),
		filteredModels,
		xaiAuthenticated = false,
		onUpdate,
		onAddModel,
		onRemoveModel,
		onFetchModels,
		onToggleModel
	}: {
		provider: ProviderConfig;
		modelSearch?: string;
		filteredModels: string[];
		xaiAuthenticated?: boolean;
		onUpdate: (patch: Partial<ProviderConfig>) => void;
		onAddModel: (model: string) => void;
		onRemoveModel: (model: string) => void;
		onFetchModels: () => void;
		onToggleModel: (model: string) => void;
	} = $props();

	let manualModel = $state('');

	const fetchStatus = $derived(settingsStore.modelFetchStatus(provider));

	function addManualModel(event: SubmitEvent) {
		event.preventDefault();
		if (!manualModel.trim()) return;
		onAddModel(manualModel);
		manualModel = '';
		modelSearch = '';
	}

	function canFetchModels(next: ProviderConfig) {
		if (fetchStatus.fetching || !next.baseURL.trim()) return false;
		return (
			next.method === 'codex' ||
			next.method === 'opencode-go' ||
			next.method === 'ollama' ||
			(next.method === 'xai' ? xaiAuthenticated : next.apiKey.trim().length > 0)
		);
	}
</script>

{#if provider.method === 'ollama'}
	<SettingsSection
		class="model-section"
		title="Ollama Local"
		description="No API key. Health checks and model pulls stay on loopback only."
	>
		<OllamaProviderPanel {provider} {onUpdate} />
	</SettingsSection>
{:else}
	<SettingsSection class="model-section" title="Models">
		{#snippet description()}
			{#if provider.method === 'codex'}
				Use Fetch models to refresh models from your ChatGPT browser session.
			{:else if provider.method === 'xai'}
				Use Fetch models to refresh the available Grok models from xAI.
			{:else if provider.method === 'opencode-go'}
				Use Fetch models to refresh the latest list from <code>/models</code> at OpenCode Go.
			{:else}
				Use Fetch models to refresh the latest list from <code>/models</code>.
			{/if}
		{/snippet}
		{#snippet actions()}
			<SettingsButton onclick={onFetchModels} disabled={!canFetchModels(provider)}>
				{#if fetchStatus.fetching}<span class="spin"><LoaderCircle size={14} /></span>{/if}
				{modelFetchLabel(fetchStatus.attempt)}
			</SettingsButton>
		{/snippet}
		{#if fetchStatus.failure}
			<p class="settings-field-hint error" role="alert">
				Could not fetch models: {fetchStatus.failure.message}
				{#if fetchStatus.failure.attempts > 1}(stopped after {fetchStatus.failure.attempts}
					attempts){/if}. You can still add models by hand below.
			</p>
		{/if}

		<form class="manual-row" onsubmit={addManualModel}>
			<input
				class="manual-input"
				bind:value={manualModel}
				placeholder="Add a model by name (e.g. gpt-5)"
				aria-label="Model name to add"
				spellcheck="false"
			/>
			<SettingsButton type="submit" variant="secondary" disabled={!manualModel.trim()}>
				Add model
			</SettingsButton>
		</form>

		<input
			class="model-search"
			bind:value={modelSearch}
			placeholder="Search models..."
			spellcheck="false"
		/>

		<div class="model-list">
			{#each filteredModels as model (model)}
				{@const limits = modelStore.limitFor(provider.id, model)}
				<div class="model-entry">
					<ModelRow
						{model}
						providerId={provider.id}
						enabled={provider.enabledModels.includes(model)}
						context={limits?.context}
						inputModalities={limits?.inputModalities}
						modalitiesKnown={limits?.visionKnown}
						onclick={() => onToggleModel(model)}
					/>
					{#if provider.manualModels?.includes(model)}
						<SettingsButton
							variant="icon"
							class="model-remove"
							aria-label="Remove {model}"
							title="Remove this model you added"
							onclick={() => onRemoveModel(model)}
						>
							<X size={13} />
						</SettingsButton>
					{/if}
				</div>
			{:else}
				<p class="empty-models">
					{provider.models.length === 0
						? 'No models yet. Fetch the list or add one by name.'
						: 'No models match your search.'}
				</p>
			{/each}
		</div>
	</SettingsSection>
{/if}

<style>
	.manual-row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		align-items: center;
	}

	.manual-input {
		flex: 1;
		min-width: 180px;
	}

	.model-search {
		width: 100%;
		margin-bottom: var(--space-10);
	}

	.model-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-6);
	}

	.model-entry {
		display: flex;
		gap: var(--space-6);
		align-items: stretch;
	}

	.empty-models {
		padding: var(--space-12);
		font-size: 12px;
		color: var(--text-muted);
	}
</style>
