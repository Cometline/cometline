<script lang="ts">
	import { fly } from 'svelte/transition';
	import type { Snippet } from 'svelte';
	import SlashCommandMenuDetails from './SlashCommandMenuDetails.svelte';

	let {
		ariaLabel,
		class: className = '',
		menuRef = $bindable<HTMLDivElement | null>(null),
		children
	}: {
		ariaLabel: string;
		class?: string;
		menuRef?: HTMLDivElement | null;
		children: Snippet;
	} = $props();
</script>

<div
	class="skill-command-menu scrollbar-none {className}"
	role="listbox"
	aria-label={ariaLabel}
	bind:this={menuRef}
	transition:fly={{ y: 6, duration: 120 }}
>
	<SlashCommandMenuDetails>{@render children()}</SlashCommandMenuDetails>
</div>

<style>
	.skill-command-menu {
		position: absolute;
		left: 14px;
		right: 14px;
		bottom: calc(100% + 8px);
		z-index: 28;
		display: flex;
		flex-direction: column;
		justify-content: flex-start;
		align-items: stretch;
		max-height: 260px;
		overflow: auto;
		padding: var(--space-6);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-14);
		background: var(--mist-alpha-98);
		box-shadow: var(--shadow-card);
	}

	.skill-command-menu :global(.slash-menu-details) {
		flex: 0 0 auto;
	}

	.skill-command-menu :global(.skill-command-option) {
		display: flex;
		width: 100%;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-9) var(--space-10);
		border: none;
		border-radius: var(--radius-10);
		background: transparent;
		text-align: left;
		cursor: pointer;
	}

	.skill-command-menu :global(.skill-command-option:hover),
	.skill-command-menu :global(.skill-command-option.highlighted) {
		background: var(--ink-alpha-6);
	}

	.skill-command-menu :global(.skill-command-name) {
		font-size: 12px;
		font-weight: 700;
		color: var(--text-main);
	}

	.skill-command-menu :global(.skill-command-description) {
		font-size: 11px;
		line-height: 1.35;
		color: var(--text-soft);
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
	}

	.skill-command-menu :global(.skill-command-empty) {
		margin: 0;
		padding: var(--space-10) var(--space-12);
		font-size: 12px;
		color: var(--text-muted);
	}

	.skill-command-menu :global(.skill-command-loading) {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		margin: 0;
		padding: var(--space-10) var(--space-12);
		font-size: 12px;
		color: var(--text-muted);
	}

	.skill-command-menu :global(.slash-group-heading) {
		margin: 0;
		padding: var(--space-8) var(--space-10) var(--space-4);
		font-size: 10px;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--text-soft);
	}

	.skill-command-menu :global(.slash-group-heading:first-child) {
		padding-top: var(--space-4);
	}

	.skill-command-menu :global(.workspace-option-row) {
		display: flex;
		align-items: stretch;
		gap: var(--space-4);
		border-radius: var(--radius-10);
	}

	.skill-command-menu :global(.workspace-option-row.highlighted),
	.skill-command-menu :global(.workspace-option-row:hover),
	.skill-command-menu :global(.workspace-option-row:focus-within) {
		background: var(--ink-alpha-6);
	}

	.skill-command-menu :global(.workspace-option-row .skill-command-option) {
		flex: 1;
		min-width: 0;
	}

	.skill-command-menu :global(.workspace-option-row .skill-command-option:hover),
	.skill-command-menu :global(.workspace-option-row .skill-command-option.highlighted) {
		background: transparent;
	}

	.skill-command-menu :global(.workspace-delete-btn) {
		flex: 0 0 auto;
		align-self: center;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		margin-right: var(--space-4);
		border: none;
		border-radius: var(--radius-8);
		background: transparent;
		color: var(--text-soft);
		cursor: pointer;
		opacity: 0;
		transition: opacity 120ms ease;
	}

	.skill-command-menu :global(.workspace-option-row:hover .workspace-delete-btn),
	.skill-command-menu :global(.workspace-option-row:focus-within .workspace-delete-btn),
	.skill-command-menu :global(.workspace-delete-btn:focus-visible) {
		opacity: 1;
	}

	.skill-command-menu :global(.workspace-delete-btn:hover) {
		background: var(--error-alpha-10);
		color: var(--status-error);
	}

	.skill-command-menu :global(.workspace-delete-btn:disabled) {
		opacity: 0.4;
		cursor: not-allowed;
	}

	.skill-command-menu :global(.skill-command-loading .mention-spinner) {
		flex-shrink: 0;
		color: var(--text-soft);
		animation: mention-spin 0.7s linear infinite;
	}

	@keyframes mention-spin {
		to {
			transform: rotate(360deg);
		}
	}

	.skill-command-menu:global(.model-command-menu) {
		max-height: 320px;
		overflow-y: auto;
	}

	@media (prefers-reduced-motion: reduce) {
		.skill-command-menu :global(.skill-command-loading .mention-spinner) {
			animation: none;
		}
	}
</style>
