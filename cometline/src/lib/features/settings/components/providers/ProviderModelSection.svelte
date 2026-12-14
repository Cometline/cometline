<script lang="ts">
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
				{#if fetchStatus.fetching}<span class="spin"><LoaderCircle size={14} /></span>{/if}
				{modelFetchLabel(fetchStatus.attempt)}
			</button>
		</div>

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
						<button
							class="model-remove"
							aria-label="Remove {model}"
							title="Remove this model you added"
							onclick={() => onRemoveModel(model)}
						>
							<X size={13} />
						</button>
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

	.model-entry {
		display: flex;
		gap: 6px;
		align-items: stretch;
	}

	.model-remove {
		display: grid;
		place-items: center;
		flex: none;
		width: 34px;
		border: 1px solid var(--border-soft);
		border-radius: 10px;
		background: transparent;
		color: var(--text-muted);
		cursor: pointer;
	}

	.model-remove:hover {
		color: var(--status-error);
	}

	.empty-models {
		padding: 12px;
		font-size: 12px;
		color: var(--text-muted);
	}
</style>
