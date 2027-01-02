<script lang="ts">
	import { Check } from '@lucide/svelte';
	import ProviderLogo from '#lib/features/settings/components/ProviderLogo.svelte';
	import type { ProviderConfig } from '#lib/types.js';
	import { METHOD_HINTS, providerLabel } from '#lib/features/onboarding/setup-wizard.js';
	import StepIntro from './StepIntro.svelte';

	let {
		providers,
		selectedProviderIds,
		guide,
		onToggle
	}: {
		providers: ProviderConfig[];
		selectedProviderIds: string[];
		guide: string;
		onToggle: (id: string) => void;
	} = $props();
</script>

<StepIntro>
	{guide} needs a model provider to think with. Choose one or more. You can add others later in Settings
	→ Models.
</StepIntro>
<div class="provider-list">
	{#each providers as provider (provider.id)}
		{@const selected = selectedProviderIds.includes(provider.id)}
		<button
			type="button"
			class={['setup-wizard-choice', { selected }]}
			aria-pressed={selected}
			onclick={() => onToggle(provider.id)}
		>
			<ProviderLogo method={provider.method} />
			<span class="setup-wizard-choice-copy">
				<strong>{providerLabel(provider)}</strong>
				<small>{METHOD_HINTS[provider.method]}</small>
			</span>
			<span class="setup-wizard-check"><Check size={12} stroke-width={3} /></span>
		</button>
	{/each}
</div>

<style>
	.provider-list {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
		gap: var(--space-10);
		padding: var(--space-3);
	}
</style>
