<script lang="ts">
	import SettingsField from '../SettingsField.svelte';
	import SettingsSection from '../SettingsSection.svelte';
	import SettingsButton from '../SettingsButton.svelte';
	import { LoaderCircle } from '@lucide/svelte';
	import { cancelMemoryReembed } from '#lib/client/cometmind.js';
	import { embeddingOptionKey } from '#lib/embedding-models.js';
	import type { SettingsMemoryPanel } from '#lib/features/settings/settings-memory-panel.svelte.js';

	let { panel }: { panel: SettingsMemoryPanel } = $props();
</script>

<SettingsSection
	inline
	title="Embedding model"
	description="The model used to store and search semantic memories."
>
	{#if panel.s.loading}
		<p class="settings-field-hint">Loading memory settings…</p>
	{:else if !panel.s.settings}
		<p class="settings-field-hint">
			{panel.s.loadError || 'Could not load memory settings.'}
		</p>
	{:else}
		<div class="embedding-row">
			<div class="embedding-control-row">
				<SettingsField label="Embedding model">
					{#if panel.embeddingDropdownOptions.length === 0}
						<p class="empty-embedding">
							No embedding models enabled. Enable an embedding model under Models
							(Ollama Local recommended for private memory).
						</p>
					{:else}
						<select
							value={panel.resolvedEmbeddingKey}
							onchange={(event) => {
								panel.s.selectedEmbeddingKey = event.currentTarget.value;
							}}
						>
							<option value="">Select embedding model…</option>
							{#each panel.embeddingDropdownOptions as option (embeddingOptionKey(option))}
								<option value={embeddingOptionKey(option)}>
									{option.method === 'ollama'
										? 'Local · '
										: ''}{option.providerName}
									· {option.model}{option.orphan ? ' (enable in Models)' : ''}
								</option>
							{/each}
						</select>
					{/if}
				</SettingsField>
				<SettingsButton
					class="reembed-button"
					onclick={() => void panel.forceReembed()}
					disabled={panel.s.reembedding ||
						panel.s.saving ||
						panel.s.loading ||
						panel.s.fullMemories.length === 0 ||
						panel.s.reembedJob?.status === 'running'}
				>
					{#if panel.s.reembedding}<span class="spin"><LoaderCircle size={14} /></span
						>{/if}
					Re-embed
				</SettingsButton>
			</div>
			{#if panel.s.reembedStatus || (panel.s.reembedJob?.status && ['pending', 'running'].includes(panel.s.reembedJob.status))}
				<div class="reembed-status">
					<p>
						{panel.s.reembedStatus ||
							`Re-embedding… ${panel.s.reembedJob?.completed ?? 0}/${panel.s.reembedJob?.total ?? 0}`}
					</p>
					{#if panel.s.reembedJob?.status === 'running'}
						<SettingsButton onclick={() => void cancelMemoryReembed()}>
							Cancel re-embed
						</SettingsButton>
					{/if}
				</div>
			{/if}
		</div>
	{/if}
</SettingsSection>

<style>
	.empty-embedding {
		margin: 0;
		padding: var(--space-10) var(--space-11);
		border: 1px dashed var(--border-soft);
		border-radius: var(--radius-11);
		background: var(--surface-alpha-50);
		font-size: 12px;
		font-weight: 500;
		color: var(--text-muted);
	}

	.embedding-row {
		display: grid;
		gap: var(--space-12);
	}

	.embedding-control-row {
		display: flex;
		align-items: flex-end;
		gap: var(--space-8);
	}

	.reembed-status {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-10);
	}

	.reembed-status p {
		margin: 0;
		font-size: 12px;
		line-height: 1.45;
		color: var(--text-muted);
	}

	.spin {
		display: inline-flex;
		margin-right: var(--space-4);
		animation: spin 0.8s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
