<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		variant = 'default',
		class: className = '',
		children
	}: {
		variant?: 'memory' | 'error' | 'default';
		class?: string;
		children: Snippet;
	} = $props();
</script>

<div class="event-card {variant}-card {className}">
	{@render children()}
</div>

<style>
	.event-card {
		min-width: 0;
		width: 100%;
		border: 1px solid var(--border-soft);
		background: var(--surface-alpha-68);
		border-radius: var(--radius-14);
		padding: var(--space-10) var(--space-12);
		color: var(--text-muted);
		box-shadow: 0 6px 18px var(--ink-alpha-4);
	}

	.error-card {
		color: var(--status-error);
		background: var(--status-error-bg);
		border-color: var(--status-error-border);
	}

	:global(.event-title) {
		display: flex;
		align-items: center;
		gap: var(--space-7);
		font-size: 12px;
		font-weight: 650;
		color: var(--text-main);
		margin-bottom: var(--space-7);
	}

	:global(.event-title svg:last-child) {
		flex-shrink: 0;
	}
</style>
