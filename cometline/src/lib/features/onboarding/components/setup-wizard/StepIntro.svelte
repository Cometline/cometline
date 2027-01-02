<script lang="ts">
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<p class="step-intro">{@render children()}</p>

<style>
	.step-intro {
		margin: 0;
		font-size: 13px;
		line-height: 1.55;
		color: var(--text-muted);
	}

	.step-intro :global(strong) {
		font-weight: 650;
		color: var(--text-main);
	}
</style>
