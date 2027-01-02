<script lang="ts">
	import { LoaderCircle, RefreshCw, X } from '@lucide/svelte';
	import type { ProviderConfig } from '#lib/types.js';
	import ModelRow from '#lib/features/settings/components/ModelRow.svelte';
	import SettingsButton from '#lib/features/settings/components/SettingsButton.svelte';
	import SettingsField from '#lib/features/settings/components/SettingsField.svelte';
	import SettingsSearchField from '#lib/features/settings/components/SettingsSearchField.svelte';
	import { modelFetchLabel } from '#lib/features/settings/model-fetch-retry.js';
	import {
		groupModelOptions,
		type ModelEntry
	} from '#lib/features/settings/model-roles-panel-options.js';
	import { modelStore } from '#lib/stores/model.svelte.js';
	import type { ModelFetchStatus } from '#lib/stores/settings.svelte.js';
	import { chatModels, providerLabel } from '#lib/features/onboarding/setup-wizard.js';
	import OllamaDownloads from './OllamaDownloads.svelte';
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
		modelOptions,
		defaultModel,
		findProvider,
		onShowProvider,
		onFetchModels,
		onSelectModel,
		onAddModel,
		onRemoveModel,
		onPatchProvider,
		onSetDefault
	}: {
		providers: ProviderConfig[];
		activeProviderId: string;
		provider: ProviderConfig | undefined;
		filteredModels: string[];
		modelFilter: string;
		canFetch: (provider: ProviderConfig) => boolean;
		fetchStatus: ModelFetchStatus | undefined;
		modelOptions: ModelEntry[];
		defaultModel: ModelEntry | undefined;
		findProvider: (id: string) => ProviderConfig | undefined;
		onShowProvider: (id: string) => void;
		onFetchModels: () => void;
		onSelectModel: (model: string) => void;
		onAddModel: (model: string) => void;
		onRemoveModel: (model: string) => void;
		onPatchProvider: (id: string, patch: Partial<ProviderConfig>) => void;
		onSetDefault: (id: string) => void;
	} = $props();

	let manualModel = $state('');
	let showManual = $state(false);
	const available = $derived(provider ? chatModels(provider.models).length : 0);
	const groups = $derived(groupModelOptions(modelOptions));

	function addManualModel(event: SubmitEvent) {
		event.preventDefault();
		if (!manualModel.trim()) return;
		onAddModel(manualModel);
		manualModel = '';
	}
</script>

{#snippet selectionBadge(tab: ProviderConfig)}
	{@const count = chatModels(tab.enabledModels).length}
	{#if count > 0}<span class="selection-count">{count}</span>{/if}
{/snippet}

<ProviderTabs {providers} {activeProviderId} onSelect={onShowProvider} badge={selectionBadge} />
{#if provider}
	{@const local = provider.method === 'ollama'}
	<StepIntro>
		Choose the {providerLabel(provider)} models you want in the model picker. You can switch between
		them in any chat.
	</StepIntro>
	<div class="settings-panel-frame setup-wizard-fields">
		<div class="toolbar">
			{#if available > 0}
				<SettingsSearchField
					compact
					label="Filter models"
					placeholder="Filter {available} models"
					bind:value={modelFilter}
				/>
			{:else}
				<p class="settings-field-hint">
					{fetchStatus?.fetching
						? 'Loading models…'
						: local
							? 'No chat models installed yet.'
							: 'No models yet.'}
				</p>
			{/if}
			<SettingsButton onclick={onFetchModels} disabled={!canFetch(provider)}>
				{#if fetchStatus?.fetching}<LoaderCircle size={14} class="spin" />{:else}<RefreshCw
						size={14}
					/>{/if}
				{fetchStatus?.fetching && fetchStatus.attempt <= 1
					? 'Fetching…'
					: modelFetchLabel(fetchStatus?.attempt ?? 0)}
			</SettingsButton>
		</div>
		{#if fetchStatus?.failure}
			<p class="settings-field-hint error" role="alert">
				Could not fetch models: {fetchStatus.failure.message}{fetchStatus.failure.attempts >
				1
					? ` (stopped after ${fetchStatus.failure.attempts} attempts)`
					: ''}. Check your connection details or add a model by name.
			</p>
		{/if}
		{#if available > 0}
			<div class="settings-scroll-list model-list">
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
							onclick={() => onSelectModel(model)}
						/>
						{#if provider.manualModels?.includes(model)}
							<SettingsButton
								variant="icon"
								class="model-remove"
								aria-label="Remove {model}"
								onclick={() => onRemoveModel(model)}
							>
								<X size={13} />
							</SettingsButton>
						{/if}
					</div>
				{:else}
					<p class="settings-field-hint">No models match “{modelFilter}”.</p>
				{/each}
			</div>
		{/if}
		{#if local}
			{@const id = provider.id}
			{@const fallback = provider}
			{#key id}
				<OllamaDownloads
					getProvider={() => findProvider(id) ?? fallback}
					onUpdate={(patch) => onPatchProvider(id, patch)}
				/>
			{/key}
		{:else if !showManual && available > 0 && !fetchStatus?.failure}
			<div>
				<SettingsButton variant="link" onclick={() => (showManual = true)}>
					Add a model by name
				</SettingsButton>
			</div>
		{:else}
			<form class="setup-wizard-inline" onsubmit={addManualModel}>
				<input
					type="text"
					bind:value={manualModel}
					placeholder="Add a model by name"
					aria-label="Model name to add"
					spellcheck="false"
				/>
				<SettingsButton type="submit" disabled={!manualModel.trim()}
					>Add model</SettingsButton
				>
			</form>
		{/if}
	</div>
{/if}

{#if defaultModel}
	<div>
		<SettingsField
			label="Default model"
			note="New chats start with this model. Titles, memory extraction, and background jobs use it too."
		>
			<select value={defaultModel.id} onchange={(e) => onSetDefault(e.currentTarget.value)}>
				{#each groups as group (group.providerId)}
					<optgroup label={group.providerName}>
						{#each group.options as option (option.id)}
							<option value={option.id}
								>{option.providerName} · {option.modelId}</option
							>
						{/each}
					</optgroup>
				{/each}
			</select>
		</SettingsField>
	</div>
{/if}

<style>
	.selection-count {
		display: grid;
		place-items: center;
		min-width: 18px;
		height: 18px;
		padding: 0 var(--space-5);
		border-radius: var(--radius-pill);
		background: var(--accent-alpha-10);
		color: var(--accent);
		font-size: 11px;
		font-weight: 650;
	}

	.toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-10);
	}

	.model-list {
		max-height: 200px;
		padding-right: var(--space-4);
	}

	.model-entry {
		display: flex;
		flex: none;
		gap: var(--space-6);
	}
</style>
