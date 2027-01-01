<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		loading,
		loadingLabel,
		emptyLabel,
		item,
		path,
		notice = '',
		readonly = false,
		value = $bindable(),
		actions
	}: {
		loading: boolean;
		loadingLabel: string;
		emptyLabel: string;
		item: { name: string; description: string } | null;
		path?: string;
		notice?: string;
		readonly?: boolean;
		value: string;
		actions: Snippet;
	} = $props();
</script>

<section class="item-preview settings-panel-frame">
	{#if loading}
		<p class="page-muted">{loadingLabel}</p>
	{:else if item}
		<header class="preview-header">
			<div class="preview-summary">
				<h2>{item.name}</h2>
				<div class="preview-meta">
					<p>{item.description}</p>
					{#if path !== undefined}
						<p class="skill-path">{path}</p>
					{/if}
					{#if notice}
						<p>{notice}</p>
					{/if}
				</div>
			</div>
			<div class="preview-actions">
				{@render actions()}
			</div>
		</header>
		<textarea class="item-markdown" bind:value spellcheck="false" {readonly}></textarea>
	{:else}
		<p class="page-muted">{emptyLabel}</p>
	{/if}
</section>

<style>
	.preview-summary {
		min-width: 0;
		width: 100%;
	}

	.preview-meta {
		max-height: 7.5rem;
		overflow: auto;
	}

	.preview-header h2 {
		margin: 0;
		color: var(--text-main);
		overflow-wrap: anywhere;
	}

	.preview-header p,
	.page-muted {
		margin: var(--space-6) 0 0;
		font-size: 12px;
		line-height: 1.5;
		color: var(--text-muted);
	}

	.preview-header {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: var(--space-10);
		margin-bottom: var(--space-12);
	}

	.item-preview {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		overflow: hidden;
	}

	.skill-path {
		word-break: break-all;
		font-family: var(--font-mono, 'SFMono-Regular', ui-monospace, monospace);
		font-size: 11px;
	}

	.preview-actions {
		display: flex;
		gap: var(--space-8);
		flex-wrap: wrap;
		justify-content: flex-end;
		width: 100%;
	}

	.item-markdown {
		margin: 0;
		padding: var(--space-12);
		border-radius: var(--radius-12);
		border: 1px solid var(--border-soft);
		background: var(--app-bg);
		white-space: pre-wrap;
		font-size: 12px;
		line-height: 1.5;
		color: var(--text-main);
		overflow: auto;
		flex: 1 1 auto;
		min-height: 0;
		width: 100%;
		box-sizing: border-box;
		resize: none;
		font-family: var(--font-mono, 'SFMono-Regular', ui-monospace, monospace);
	}

	.item-markdown[readonly] {
		opacity: 0.82;
	}

	@media (max-width: 980px) {
		.preview-actions {
			justify-content: flex-start;
		}
	}

	@container main-pane (max-width: 760px) {
		.preview-actions {
			justify-content: flex-start;
		}
	}
</style>
