<script lang="ts">
	import type { Snippet } from 'svelte';

	let { label, children }: { label: string; children: Snippet } = $props();
</script>

<label class="field">
	<span class="field-label">{label}</span>
	{@render children()}
</label>

<style>
	.field {
		display: grid;
		gap: var(--space-6);
		margin-bottom: var(--space-16);
	}

	.field-label {
		font-size: 12px;
		font-weight: 600;
		color: var(--text-main);
	}
</style>
