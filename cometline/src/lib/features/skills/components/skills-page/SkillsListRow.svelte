<script lang="ts">
	import { tick } from 'svelte';

	let {
		name,
		description,
		active,
		unseen = false,
		badges = [],
		onclick
	}: {
		name: string;
		description: string;
		active: boolean;
		unseen?: boolean;
		badges?: string[];
		onclick: () => void;
	} = $props();

	let row = $state<HTMLButtonElement | null>(null);

	$effect(() => {
		if (!active || !row) return;
		void tick().then(() => {
			if (typeof row?.scrollIntoView === 'function') {
				row.scrollIntoView({ block: 'nearest' });
			}
		});
	});
</script>

<button type="button" class="item-row" class:active bind:this={row} {onclick}>
	<strong>
		{name}
		{#if unseen}<span class="unseen-dot" aria-label="Updated"></span>{/if}
		{#each badges as badge (badge)}
			<span class="skill-badge">{badge}</span>
		{/each}
	</strong>
	<p>{description}</p>
</button>

<style>
	.item-row {
		width: 100%;
		text-align: left;
		padding: var(--space-10) var(--space-12);
		border: none;
		border-bottom: 1px solid var(--shadow-alpha-6);
		background: transparent;
		cursor: pointer;
	}

	.item-row:last-child {
		border-bottom: 0;
	}

	.item-row.active {
		background: var(--accent-alpha-8);
	}

	.item-row strong {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-6);
		align-items: center;
		font-size: 12px;
		color: var(--text-main);
	}

	.item-row p {
		margin: var(--space-4) 0 0;
		font-size: 11px;
		line-height: 1.45;
		color: var(--text-muted);
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 4;
		line-clamp: 4;
		overflow: hidden;
	}

	.unseen-dot {
		width: 6px;
		height: 6px;
		border-radius: var(--radius-pill);
		background: var(--accent);
	}

	.skill-badge {
		font-size: 10px;
		font-weight: 700;
		padding: var(--space-1) var(--space-6);
		border-radius: var(--radius-pill);
		background: var(--ink-alpha-8);
		color: var(--text-muted);
	}
</style>
