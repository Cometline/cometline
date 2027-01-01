<script lang="ts">
	import type { Snippet } from 'svelte';
	let { children }: { children: Snippet } = $props();
</script>

<div class="slash-menu-details">
	{@render children()}
</div>

<style>
	.slash-menu-details {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		justify-content: flex-start;
	}

	.slash-menu-details :global(.skill-command-option.mention-option) {
		flex: 0 0 auto;
		flex-direction: row;
		align-items: center;
		justify-content: flex-start;
		gap: var(--space-8);
		padding: var(--space-7) var(--space-10);
		text-align: left;
	}

	.slash-menu-details :global(.skill-command-option.mention-option svg) {
		flex-shrink: 0;
		color: var(--text-soft);
	}

	.slash-menu-details :global(.mention-path) {
		flex: 1;
		min-width: 0;
		font-size: 12px;
		font-weight: 500;
		color: var(--text-main);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.slash-menu-details :global(.mention-hint) {
		margin: var(--space-2) 0 0;
		padding: var(--space-6) var(--space-10) var(--space-2);
		font-size: 10px;
		color: var(--text-soft);
		border-top: 1px solid var(--border-soft);
	}

	.slash-menu-details :global(.skill-command-option.model-command-option) {
		position: relative;
		padding-right: var(--space-28);
	}

	.slash-menu-details :global(.skill-command-option.model-command-option.is-selected) {
		background: var(--accent-alpha-4);
	}

	.slash-menu-details :global(.model-command-name) {
		display: inline-flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-4);
		min-width: 0;
	}

	.slash-menu-details :global(.model-command-label) {
		display: inline-flex;
		align-items: center;
		gap: var(--space-5);
		min-width: 0;
	}

	.slash-menu-details :global(.model-command-context-hint) {
		font-weight: 500;
		color: var(--text-soft);
	}

	.slash-menu-details :global(.model-command-check) {
		position: absolute;
		right: 10px;
		top: 50%;
		transform: translateY(-50%);
		color: var(--accent-alpha-70);
	}
</style>
