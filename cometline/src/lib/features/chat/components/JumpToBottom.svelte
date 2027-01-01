<script lang="ts">
	import { ChevronDown } from '@lucide/svelte';

	let { onclick }: { onclick: () => void } = $props();
</script>

<button type="button" class="jump-to-bottom" {onclick} aria-label="Jump to latest">
	<ChevronDown size={16} />
	<span>Jump to latest</span>
</button>

<style>
	.jump-to-bottom {
		position: absolute;
		bottom: 20px;
		left: 50%;
		transform: translateX(-50%);
		display: inline-flex;
		align-items: center;
		gap: var(--space-6);
		padding: var(--space-8) var(--space-14);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-pill);
		background: var(--surface-alpha-92);
		color: var(--text-main);
		font-size: 12px;
		font-weight: 600;
		box-shadow: 0 4px 16px var(--ink-alpha-12);
		cursor: pointer;
		z-index: 10;
		backdrop-filter: blur(6px);
	}

	.jump-to-bottom:hover {
		background: var(--surface-alpha-100);
	}
</style>
