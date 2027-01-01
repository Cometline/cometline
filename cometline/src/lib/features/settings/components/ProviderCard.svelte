<script lang="ts">
	import { fly } from 'svelte/transition';
	import type { ProviderMethod } from '#lib/types.js';
	import ProviderLogo from './ProviderLogo.svelte';

	let {
		name,
		method,
		selected = false,
		enabled = false,
		onclick
	}: {
		name: string;
		method: ProviderMethod;
		selected?: boolean;
		enabled?: boolean;
		onclick: () => void;
	} = $props();

	let displayName = $derived(name.trim().toLowerCase() === 'openai' ? 'OpenAI' : name);
</script>

<button
	class="provider-card"
	class:selected
	class:enabled
	{onclick}
	transition:fly={{ y: 4, duration: 100 }}
>
	<span class="provider-identity">
		<ProviderLogo {method} />
		<strong>{displayName}</strong>
	</span>
	<span class="provider-dot" aria-hidden="true"></span>
</button>

<style>
	.provider-card strong {
		font-size: 12px;
		color: var(--text-main);
	}

	.provider-identity {
		display: flex;
		align-items: center;
		min-width: 0;
		gap: var(--space-8);
	}

	.provider-identity strong {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.provider-dot {
		width: 8px;
		height: 8px;
		border-radius: var(--radius-pill);
		background: var(--muted-alpha-80);
	}
</style>
