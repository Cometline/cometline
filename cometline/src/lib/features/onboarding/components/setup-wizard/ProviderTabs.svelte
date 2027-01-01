<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { ProviderConfig } from '#lib/types.js';
	import { providerLabel } from '#lib/features/onboarding/setup-wizard.js';

	let {
		providers,
		activeProviderId,
		onSelect,
		badge
	}: {
		providers: ProviderConfig[];
		activeProviderId: string;
		onSelect: (id: string) => void;
		badge: Snippet<[ProviderConfig]>;
	} = $props();
</script>

<div class="provider-tabs" aria-label="Selected providers">
	{#each providers as provider (provider.id)}
		<button
			class:active={provider.id === activeProviderId}
			onclick={() => onSelect(provider.id)}
		>
			{providerLabel(provider)}
			{@render badge(provider)}
		</button>
	{/each}
</div>

<style>
	.provider-tabs {
		display: flex;
		gap: var(--space-6);
		margin-bottom: var(--space-16);
		overflow-x: auto;
	}

	.provider-tabs button {
		display: flex;
		align-items: center;
		gap: var(--space-5);
		flex-shrink: 0;
		padding: var(--space-6) var(--space-9);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-8);
		background: var(--panel-bg);
		color: var(--text-muted);
		font: inherit;
		font-size: 11px;
		cursor: pointer;
	}

	.provider-tabs button.active {
		border-color: var(--accent);
		color: var(--accent);
	}
</style>
