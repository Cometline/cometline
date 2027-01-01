<script lang="ts">
	import SettingsSection from '../SettingsSection.svelte';
	import type { ProviderConfig } from '#lib/types.js';
	import { formatBytes, type OllamaInstalledModel } from '#lib/ollama/client.js';
	import { modelStore } from '#lib/stores/model.svelte.js';
	import ModelRow from '../ModelRow.svelte';

	let {
		provider,
		installed,
		onToggleModel
	}: {
		provider: ProviderConfig;
		installed: OllamaInstalledModel[];
		onToggleModel: (model: string) => void;
	} = $props();
</script>

<SettingsSection
	subsection
	title="Installed models"
	description="Disk usage shown when available. To free space, remove models in Ollama (Cometline does not delete shared model files)."
>
	{#if installed.length === 0}
		<p class="settings-field-hint">No models installed yet.</p>
	{:else}
		<div class="model-list">
			{#each installed as model (model.name)}
				{@const limits = modelStore.limitFor(provider.id, model.name)}
				<div class="installed-row">
					<ModelRow
						model={model.name}
						providerId={provider.id}
						enabled={provider.enabledModels.includes(model.name)}
						context={limits?.context}
						inputModalities={limits?.inputModalities}
						modalitiesKnown={limits?.visionKnown}
						onclick={() => onToggleModel(model.name)}
					/>
					{#if model.size}
						<small class="size-meta">{formatBytes(model.size)}</small>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</SettingsSection>

<style>
	.size-meta {
		font-size: 11px;
		color: var(--text-muted);
	}

	.model-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-6);
	}

	.installed-row {
		display: grid;
		gap: var(--space-2);
	}

	.installed-row .size-meta {
		padding-left: var(--space-2);
	}
</style>
