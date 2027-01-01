<script lang="ts">
	import SettingsButton from './SettingsButton.svelte';
	import type { MemorySettings } from '#lib/client/cometmind.js';
	import type { SavedEmbeddingRef } from '#lib/embedding-models.js';
	import EmbeddingModelSection from './model-roles/EmbeddingModelSection.svelte';
	import SettingsMemoryRetrieval from './memory/SettingsMemoryRetrieval.svelte';
	import { createSettingsMemoryPanel } from '#lib/features/settings/settings-memory-panel.svelte.js';
	import type { ProviderConfig } from '#lib/types.js';

	interface Props {
		providers?: ProviderConfig[];
		savedEmbedding?: SavedEmbeddingRef;
		onEmbeddingSaved?: (embedding: MemorySettings['embedding']) => void | Promise<void>;
	}

	let { providers = [], savedEmbedding, onEmbeddingSaved }: Props = $props();

	const panel = createSettingsMemoryPanel({
		getProviders: () => providers,
		getSavedEmbedding: () => savedEmbedding,
		onEmbeddingSaved: (embedding) => onEmbeddingSaved?.(embedding)
	});

	export function isBusy(): boolean {
		return panel.isBusy();
	}

	export function applySavedMemory(next: MemorySettings) {
		panel.applySavedMemory(next);
	}

	export function isDirty(): boolean {
		return panel.isDirty();
	}

	export function buildSavePayload(): MemorySettings {
		return panel.buildSavePayload();
	}

	export function syncFields() {
		panel.syncFields();
	}

	export async function saveMemorySettings() {
		await panel.saveMemorySettings();
	}

	export function controller() {
		return panel;
	}
</script>

{#if panel.s.loading}
	<p class="muted">Loading memory settings…</p>
{:else if panel.s.settings}
	<section class="memory-panel settings-panel-frame">
		<div class="settings-panel-body">
			{#if panel.s.loadError}
				<p class="load-error">
					{panel.s.loadError}. Showing defaults — reload CometMind (Save in Settings →
					Providers) or run
					<code>make build-cometmind</code> if endpoints are missing.
					<SettingsButton variant="link" class="retry-link" onclick={panel.reload}
						>Retry</SettingsButton
					>
				</p>
			{/if}
			<SettingsMemoryRetrieval {panel} />
			<EmbeddingModelSection {panel} />
		</div>
	</section>
{:else}
	<p class="load-error">
		{panel.s.loadError || 'Could not load memory settings.'}
		<SettingsButton variant="link" class="retry-link" onclick={panel.reload}
			>Retry</SettingsButton
		>
	</p>
{/if}

<style>
	.muted,
	.load-error {
		font-size: 12px;
		color: var(--text-muted);
	}

	.load-error {
		padding: var(--space-12);
		border: 1px solid var(--error-alpha-25);
		border-radius: var(--radius-12);
		background: var(--error-alpha-6);
		color: var(--status-error);
	}
</style>
