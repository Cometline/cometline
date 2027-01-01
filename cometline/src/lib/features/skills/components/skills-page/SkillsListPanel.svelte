<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		title,
		countLabel,
		toolbar,
		children,
		footer
	}: {
		title: string;
		countLabel: string;
		toolbar?: Snippet;
		children: Snippet;
		footer?: Snippet;
	} = $props();
</script>

<section class="item-list settings-panel-frame">
	<div class="section-header">
		<h2>{title}</h2>
		<span>{countLabel}</span>
	</div>
	{@render toolbar?.()}
	<div class="item-list-scroll scrollbar-none">
		{@render children()}
	</div>
	{@render footer?.()}
</section>

<style>
	.section-header h2 {
		margin: 0;
		color: var(--text-main);
	}

	.section-header {
		display: flex;
		justify-content: space-between;
		gap: var(--space-12);
		align-items: flex-start;
		margin-bottom: var(--space-12);
	}

	.section-header span {
		font-size: 11px;
		font-weight: 700;
		padding: var(--space-3) var(--space-7);
		border-radius: var(--radius-pill);
		background: var(--ink-alpha-6);
		color: var(--text-muted);
	}

	.item-list {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		overflow: hidden;
	}

	.item-list-scroll {
		flex: 1 1 auto;
		min-height: 0;
		overflow: auto;
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-12);
		background: var(--surface-alpha-58);
	}
</style>
