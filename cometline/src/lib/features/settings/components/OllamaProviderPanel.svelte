<script lang="ts">
	import SettingsSection from './SettingsSection.svelte';
	import { onMount } from 'svelte';
	import { featuredOllamaCatalog } from '#lib/ollama/catalog.js';
	import { onOllamaPullProgress } from '#lib/ollama/client.js';
	import type { ProviderConfig } from '#lib/types.js';
	import { createOllamaPanelController } from '#lib/features/settings/ollama-panel-controller.svelte.js';
	import SettingsButton from './SettingsButton.svelte';
	import OllamaCatalogItem from './providers/OllamaCatalogItem.svelte';
	import OllamaInstalledModels from './providers/OllamaInstalledModels.svelte';
	import OllamaRuntimeStatus from './providers/OllamaRuntimeStatus.svelte';
	import { currentRuntimePlatform } from '#lib/platform.js';

	const isMac = currentRuntimePlatform() === 'mac';

	let {
		provider,
		onUpdate
	}: {
		provider: ProviderConfig;
		onUpdate: (patch: Partial<ProviderConfig>) => void;
	} = $props();

	let showAdvanced = $state(false);
	let showGuide = $state(false);
	const featured = featuredOllamaCatalog();
	const panel = createOllamaPanelController({
		getProvider: () => provider,
		onUpdate: (patch) => onUpdate(patch)
	});

	onMount(() => {
		void panel.refresh();
		return onOllamaPullProgress((payload) => panel.handlePullProgress(payload));
	});
</script>

<div class="ollama-panel">
	<OllamaRuntimeStatus
		health={panel.health}
		checking={panel.checking}
		onRefresh={() => void panel.refresh()}
	/>

	{#if !panel.health?.ok}
		<SettingsButton variant="link" onclick={() => (showGuide = !showGuide)}>
			{showGuide ? 'Hide' : 'Show'} setup guide
		</SettingsButton>
		{#if showGuide}
			<ol class="guide settings-field-hint">
				<li>
					Open the official Ollama download page and install it for your operating system.
				</li>
				<li>
					{isMac
						? 'Launch Ollama once so the local daemon listens on port 11434.'
						: 'Start the daemon with `ollama serve` (or `systemctl start ollama` for the packaged service) so it listens on 127.0.0.1:11434.'}
				</li>
				<li>Return here and click Check again — no API key is required.</li>
			</ol>
		{/if}
	{/if}

	{#if panel.error}
		<p class="settings-field-hint error">{panel.error}</p>
	{/if}

	{#if panel.health?.ok}
		<SettingsSection
			subsection
			title="Recommended models"
			description="Pull, then enable below and assign roles in Model Roles."
		>
			<div class="catalog-list">
				{#each featured as entry (entry.id)}
					<OllamaCatalogItem
						{entry}
						installedAlready={panel.installedNames.has(entry.pullName)}
						isPulling={panel.pullingId === entry.id}
						pullProgress={panel.pullingId === entry.id ? panel.pullProgress : null}
						pullDisabled={Boolean(panel.pullingId)}
						onPull={() => void panel.pullEntry(entry)}
						onCancel={() => void panel.cancelPull()}
					/>
				{/each}
			</div>
		</SettingsSection>

		<SettingsButton variant="link" onclick={() => (showAdvanced = !showAdvanced)}>
			{showAdvanced ? 'Hide' : 'Show'} advanced custom pull
		</SettingsButton>
		{#if showAdvanced}
			<div class="advanced-row">
				<input
					class="advanced-input"
					value={panel.customModel}
					oninput={(event) => (panel.customModel = event.currentTarget.value)}
					placeholder="model:tag (e.g. llama3.2:3b)"
					spellcheck="false"
					disabled={panel.pullingId.startsWith('custom:')}
				/>
				{#if panel.pullingId.startsWith('custom:')}
					{#if panel.pullProgress?.percent != null}
						<span class="settings-field-hint custom-progress"
							>{panel.pullProgress.percent}%</span
						>
					{/if}
					<SettingsButton variant="secondary" onclick={() => void panel.cancelPull()}
						>Cancel</SettingsButton
					>
				{:else}
					<SettingsButton
						variant="secondary"
						disabled={Boolean(panel.pullingId) || !panel.customModel.trim()}
						onclick={() => void panel.pullCustom()}
					>
						Pull custom
					</SettingsButton>
				{/if}
			</div>
		{/if}

		<OllamaInstalledModels
			{provider}
			installed={panel.installed}
			onToggleModel={panel.toggleModel}
		/>
	{/if}
</div>

<style>
	.ollama-panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
		min-width: 0;
	}

	.guide {
		margin: 0;
		padding-left: 1.15rem;
		display: grid;
		gap: var(--space-4);
	}

	.catalog-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-6);
	}

	.custom-progress {
		white-space: nowrap;
	}

	.advanced-row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		align-items: center;
	}

	.advanced-input {
		flex: 1;
		min-width: 180px;
	}
</style>
