<script lang="ts">
	import type { Snippet } from 'svelte';
	import ProviderLogo from '#lib/features/settings/components/ProviderLogo.svelte';
	import SettingsButton from '#lib/features/settings/components/SettingsButton.svelte';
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

{#if providers.length > 1}
	<div class="provider-tabs" role="group" aria-label="Selected providers">
		{#each providers as provider (provider.id)}
			{@const selected = provider.id === activeProviderId}
			<SettingsButton
				variant="tile"
				class="preset-chip"
				{selected}
				aria-pressed={selected}
				onclick={() => onSelect(provider.id)}
			>
				<ProviderLogo method={provider.method} />
				{providerLabel(provider)}
				{@render badge(provider)}
			</SettingsButton>
		{/each}
	</div>
{:else if providers[0]}
	<div class="provider-name">
		<ProviderLogo method={providers[0].method} />
		<strong>{providerLabel(providers[0])}</strong>
		{@render badge(providers[0])}
	</div>
{/if}

<style>
	.provider-tabs {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
	}

	.provider-name {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		font-size: 14px;
		color: var(--text-main);
	}
</style>
