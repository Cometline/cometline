<script lang="ts">
	import { Check, ExternalLink, LoaderCircle, RefreshCw } from '@lucide/svelte';
	import SettingsButton from '#lib/features/settings/components/SettingsButton.svelte';
	import SettingsField from '#lib/features/settings/components/SettingsField.svelte';
	import SettingsSection from '#lib/features/settings/components/SettingsSection.svelte';
	import { embeddingOptionKey } from '#lib/embedding-models.js';
	import { openOllamaDownloadPage } from '#lib/ollama/client.js';
	import { PRIVATE_MEMORY, PRIVATE_MEMORY_KEY } from '#lib/features/onboarding/setup-wizard.js';
	import type { SetupWizardMemory } from '#lib/features/onboarding/setup-wizard-memory.svelte.js';
	import StepIntro from './StepIntro.svelte';

	let { memory }: { memory: SetupWizardMemory } = $props();

	const usingLocal = $derived(memory.selectedEmbeddingKey === PRIVATE_MEMORY_KEY);
	const hosted = $derived(usingLocal ? '' : memory.selectedEmbeddingKey);
</script>

<StepIntro>
	Memory lets each persona recall your preferences and past work across chats. Every persona keeps
	separate memories, and an embedding model finds the relevant ones.
</StepIntro>

<section class="settings-panel-frame">
	<SettingsSection
		title="Private Memory (recommended)"
		description="Runs on this computer through Ollama. {PRIVATE_MEMORY.pullName} · {PRIVATE_MEMORY.sizeLabel} · no API key."
	>
		{#if memory.pullingPrivateMemory}
			<div class="setup-wizard-actions">
				<progress max="100" value={memory.pullProgress?.percent ?? undefined}></progress>
				<span class="settings-field-hint" aria-live="polite">
					{memory.pullProgress?.percent != null
						? `${memory.pullProgress.percent}%`
						: 'Starting…'}
				</span>
				<SettingsButton class="small" onclick={memory.cancelPrivateMemory}>
					Cancel download
				</SettingsButton>
			</div>
		{:else if memory.ollamaHealth?.ok}
			<div class="setup-wizard-actions">
				{#if usingLocal}
					<span class="ok"><Check size={15} /> Private Memory is on</span>
					<SettingsButton class="small" onclick={() => memory.selectEmbedding('')}>
						Don't use
					</SettingsButton>
				{:else}
					<SettingsButton
						variant="primary"
						onclick={() => void memory.recommendPrivateMemory()}
					>
						Use Private Memory
					</SettingsButton>
					<span class="settings-field-hint">Ollama is ready.</span>
				{/if}
			</div>
		{:else}
			<p class="settings-field-hint" aria-live="polite">
				{memory.checkingOllama || !memory.ollamaHealth
					? 'Checking for Ollama…'
					: "Ollama isn't running. Install or start it, then check again."}
			</p>
			<div class="setup-wizard-actions">
				<SettingsButton onclick={() => void openOllamaDownloadPage()}>
					<ExternalLink size={14} /> Install Ollama
				</SettingsButton>
				<SettingsButton
					onclick={() => void memory.refreshOllamaHealth()}
					disabled={memory.checkingOllama}
				>
					{#if memory.checkingOllama}<LoaderCircle
							size={14}
							class="spin"
						/>{:else}<RefreshCw size={14} />{/if}
					Check again
				</SettingsButton>
			</div>
		{/if}
		{#if memory.ollamaWizardError}
			<p class="settings-field-hint error" role="alert">{memory.ollamaWizardError}</p>
		{/if}
	</SettingsSection>
</section>

<section class="settings-panel-frame">
	<SettingsSection
		title="Or use a model from your providers"
		description="Use an embedding model your connected providers already offer."
	>
		{#if memory.memoryLoading}
			<p class="settings-field-hint">Loading memory settings…</p>
		{:else if memory.memoryError}
			<p class="settings-field-hint error" role="alert">
				Could not load memory settings: {memory.memoryError}
				<SettingsButton
					variant="link"
					class="retry-link"
					onclick={memory.loadMemorySettings}>Retry</SettingsButton
				>
			</p>
		{:else if memory.availableEmbeddingOptions.length === 0}
			<p class="settings-field-hint">
				Your providers don't offer an embedding model. OpenAI and Ollama do.
			</p>
		{:else}
			<SettingsField label="Embedding model">
				<select
					value={hosted}
					disabled={memory.pullingPrivateMemory}
					onchange={(e) => memory.selectEmbedding(e.currentTarget.value)}
				>
					<option value="">None</option>
					{#each memory.availableEmbeddingOptions as opt (embeddingOptionKey(opt))}
						<option value={embeddingOptionKey(opt)}
							>{opt.providerName} · {opt.model}</option
						>
					{/each}
				</select>
			</SettingsField>
		{/if}
	</SettingsSection>
</section>

<p class="settings-field-hint">
	{#if memory.keptEmbedding}
		Your saved embedding model, {memory.keptEmbedding}, stays in place.
	{:else if memory.selectedEmbeddingKey}
		You can change this later in Settings → Memory.
	{:else}
		This step is optional. You can turn memory on later in Settings → Memory.
	{/if}
</p>

<style>
	progress {
		flex: 1;
		min-width: 120px;
		accent-color: var(--accent);
	}

	.ok {
		display: inline-flex;
		align-items: center;
		gap: var(--space-6);
		font-size: 13px;
		font-weight: 600;
		color: var(--status-success);
	}
</style>
