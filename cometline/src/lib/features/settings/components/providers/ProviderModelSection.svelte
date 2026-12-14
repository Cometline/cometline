<script lang="ts">
	import { LoaderCircle } from '@lucide/svelte';
	import type { ProviderConfig } from '#lib/types.js';
	import { MODEL_FETCH_MAX_ATTEMPTS } from '#lib/features/settings/model-fetch-retry.js';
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
		onFetchModels,
		onToggleModel
	}: {
		provider: ProviderConfig;
		modelSearch?: string;
		filteredModels: string[];
		xaiAuthenticated?: boolean;
		onUpdate: (patch: Partial<ProviderConfig>) => void;
		onAddModel: (model: string) => void;
		onFetchModels: () => void;
		onToggleModel: (model: string) => void;
	} = $props();

	let manualModel = $state('');

	const fetchFailure = $derived(
		settingsStore.fetchModelsFailure?.providerId === provider.id
			? settingsStore.fetchModelsFailure
			: null
	);

	function addManualModel(event: SubmitEvent) {
		event.preventDefault();
		if (!manualModel.trim()) return;
		onAddModel(manualModel);
		manualModel = '';
		modelSearch = '';
	}

	function canFetchModels(next: ProviderConfig) {
		if (settingsStore.isFetchingModels || !next.baseURL.trim()) return false;
		return (
			next.method === 'codex' ||
			next.method === 'opencode-go' ||
			next.method === 'ollama' ||
			(next.method === 'xai' ? xaiAuthenticated : next.apiKey.trim().length > 0)
		);
	}
</script>

{#if provider.method === 'ollama'}
	<div class="settings-section model-section">
		<div class="settings-section-heading model-heading">
			<div>
				<h3>Ollama Local</h3>
				<p>No API key. Health checks and model pulls stay on loopback only.</p>
			</div>
		</div>
		<OllamaProviderPanel {provider} {onUpdate} />
	</div>
{:else}
	<div class="settings-section model-section">
		<div class="settings-section-heading model-heading">
			<div>
				<h3>Models</h3>
				{#if provider.method === 'codex'}
					<p>Use Fetch models to refresh models from your ChatGPT browser session.</p>
				{:else if provider.method === 'xai'}
					<p>Use Fetch models to refresh the available Grok models from xAI.</p>
				{:else if provider.method === 'opencode-go'}
					<p>
						Use Fetch models to refresh the latest list from <code>/models</code> at OpenCode
						Go.
					</p>
				{:else}
					<p>
						Use Fetch models to refresh the latest list from <code>/models</code>.
					</p>
				{/if}
			</div>
			<button class="secondary" onclick={onFetchModels} disabled={!canFetchModels(provider)}>
				{#if settingsStore.isFetchingModels}<span class="spin"
						><LoaderCircle size={14} /></span
					>{/if}
				{#if settingsStore.fetchModelsAttempt > 1}
					Retrying ({settingsStore.fetchModelsAttempt}/{MODEL_FETCH_MAX_ATTEMPTS})
				{:else}
					Fetch models
				{/if}
			</button>
		</div>

		{#if fetchFailure}
			<p class="settings-field-hint error" role="alert">
				Could not fetch models: {fetchFailure.message}
				{#if fetchFailure.attempts > 1}(stopped after {fetchFailure.attempts} attempts){/if}.
				You can still add models by hand below.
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
				<ModelRow
					{model}
					providerId={provider.id}
					enabled={provider.enabledModels.includes(model)}
					context={limits?.context}
					inputModalities={limits?.inputModalities}
					modalitiesKnown={limits?.visionKnown}
					onclick={() => onToggleModel(model)}
				/>
			{:else}
				<p class="empty-models">
					{provider.models.length === 0
						? 'No models yet. Fetch the list or add one by name.'
						: 'No models match your search.'}
				</p>
			{/each}
		</div>
	</div>
{/if}

<style>
	.model-section {
		margin-top: 4px;
		padding-top: 20px;
		border-top: 1px solid var(--border-soft);
	}

	.model-heading {
		margin-bottom: 0;
	}

	.model-heading h3 {
		margin: 0;
		font-size: 14px;
	}

	.model-heading p {
		margin: 4px 0 0;
		font-size: 12px;
		line-height: 1.45;
		color: var(--text-muted);
	}

	.model-heading code {
		font-size: 11px;
	}

	.settings-field-hint.error {
		color: var(--status-error);
	}

	.manual-row {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
	}

	.manual-input {
		flex: 1;
		min-width: 180px;
	}

	.model-search {
		width: 100%;
		margin-bottom: 10px;
	}

	.model-list {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.empty-models {
		padding: 12px;
		font-size: 12px;
		color: var(--text-muted);
	}
</style>
