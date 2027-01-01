<script lang="ts">
	import { Check } from '@lucide/svelte';
	import type { ProviderConfig } from '#lib/types.js';
	import { providerLabel } from '#lib/features/onboarding/setup-wizard.js';
	import StepIntro from './StepIntro.svelte';

	let {
		providers,
		selectedProviderIds,
		defaultProviderId,
		onToggle,
		onSetDefault
	}: {
		providers: ProviderConfig[];
		selectedProviderIds: string[];
		defaultProviderId: string;
		onToggle: (id: string) => void;
		onSetDefault: (id: string) => void;
	} = $props();
</script>

<StepIntro>
	Choose one or more LLM providers. Your default provider is used for new chats, and you can
	switch between every configured model later.
</StepIntro>
<div class="provider-list">
	{#each providers as provider (provider.id)}
		<div
			class="provider-option"
			class:selected={selectedProviderIds.includes(provider.id)}
			class:is-default={provider.id === defaultProviderId}
		>
			<button
				class="provider-select"
				aria-pressed={selectedProviderIds.includes(provider.id)}
				onclick={() => onToggle(provider.id)}
			>
				<div class="provider-option-copy">
					<strong>{providerLabel(provider)}</strong>
					<span>{provider.baseURL || 'Custom endpoint'}</span>
				</div>
				{#if selectedProviderIds.includes(provider.id)}
					<Check size={16} />
				{/if}
			</button>
			{#if selectedProviderIds.includes(provider.id)}
				<button
					class="default-provider"
					class:active={provider.id === defaultProviderId}
					onclick={() => onSetDefault(provider.id)}
				>
					{provider.id === defaultProviderId ? 'Default' : 'Make default'}
				</button>
			{/if}
		</div>
	{/each}
</div>

<style>
	.provider-list {
		display: grid;
		gap: var(--space-8);
	}

	.provider-option {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-10);
		background: var(--panel-bg);
		transition: border-color 0.15s ease;
	}

	.provider-option:hover {
		border-color: var(--accent-alpha-30);
	}

	.provider-option.is-default {
		border-color: var(--accent);
		box-shadow: 0 0 0 2px var(--accent-alpha-12);
	}

	.provider-select {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12);
		min-width: 0;
		flex: 1;
		padding: var(--space-12) var(--space-14);
		border: 0;
		background: transparent;
		color: inherit;
		cursor: pointer;
		text-align: left;
	}

	.provider-option.selected .provider-select {
		color: var(--accent);
	}

	.default-provider {
		flex-shrink: 0;
		margin-right: var(--space-10);
		padding: var(--space-5) var(--space-8);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-7);
		background: transparent;
		color: var(--text-muted);
		font: inherit;
		font-size: 10px;
		cursor: pointer;
	}

	.default-provider.active {
		border-color: transparent;
		background: var(--accent-alpha-9);
		color: var(--accent);
	}

	.provider-option-copy {
		display: grid;
		gap: var(--space-2);
	}

	.provider-option-copy strong {
		font-size: 13px;
		font-weight: 600;
		color: var(--text-main);
	}

	.provider-option-copy span {
		font-size: 11px;
		color: var(--text-muted);
	}
</style>
