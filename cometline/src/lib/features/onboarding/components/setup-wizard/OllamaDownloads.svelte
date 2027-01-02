<script lang="ts">
	import OllamaCatalogItem from '#lib/features/settings/components/providers/OllamaCatalogItem.svelte';
	import { createOllamaPanelController } from '#lib/features/settings/ollama-panel-controller.svelte.js';
	import { featuredOllamaCatalog, type OllamaCatalogEntry } from '#lib/ollama/catalog.js';
	import { onOllamaPullProgress } from '#lib/ollama/client.js';
	import type { ProviderConfig } from '#lib/types.js';

	let {
		getProvider,
		onUpdate
	}: {
		getProvider: () => ProviderConfig;
		onUpdate: (patch: Partial<ProviderConfig>) => void;
	} = $props();
	const provider = $derived(getProvider());

	const catalog = featuredOllamaCatalog().filter((entry) => entry.capabilities.chat);
	const panel = createOllamaPanelController({
		getProvider: () => getProvider(),
		onUpdate: (patch) => onUpdate(patch)
	});
	const missing = $derived(catalog.filter((entry) => !provider.models.includes(entry.pullName)));

	async function download(entry: OllamaCatalogEntry) {
		const stopProgress = onOllamaPullProgress(panel.handlePullProgress);
		await panel.pullEntry(entry).finally(stopProgress);
		const { models, enabledModels } = getProvider();
		if (models.includes(entry.pullName) && !enabledModels.includes(entry.pullName))
			panel.toggleModel(entry.pullName);
	}
</script>

{#if missing.length > 0}
	<div class="downloads">
		<span>Recommended downloads</span>
		{#each missing as entry (entry.id)}
			<OllamaCatalogItem
				{entry}
				installedAlready={false}
				isPulling={panel.pullingId === entry.id}
				pullProgress={panel.pullingId === entry.id ? panel.pullProgress : null}
				pullDisabled={Boolean(panel.pullingId)}
				onPull={() => void download(entry)}
				onCancel={() => void panel.cancelPull()}
			/>
		{/each}
	</div>
{/if}
{#if panel.error}
	<p class="settings-field-hint error" role="alert">{panel.error}</p>
{/if}

<style>
	.downloads {
		display: grid;
		gap: var(--space-8);
	}

	span {
		font-size: 12px;
		font-weight: 600;
		color: var(--text-main);
	}
</style>
