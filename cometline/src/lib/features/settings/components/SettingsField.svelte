<script lang="ts">
	import type { Snippet } from 'svelte';
	let {
		label,
		note,
		group = false,
		compact = false,
		locked = false,
		children
	}: {
		label: string;
		note?: string;
		group?: boolean;
		compact?: boolean;
		locked?: boolean;
		children: Snippet;
	} = $props();
</script>

{#if group}
	<div class="settings-field" role="group" aria-label={label}>
		<span>{label}</span>
		{@render children()}
	</div>
{:else}
	<label class="settings-field" class:compact class:locked>
		<span>{label}</span>
		{@render children()}
		{#if note}<span class="settings-field-hint">{note}</span>{/if}
	</label>
{/if}
