<script lang="ts">
	import { openWorkspaceFilePreview } from '#lib/features/workspace/open-file-preview.js';
	import { toWikiUiPath } from '#lib/wiki/paths.js';
	import { wikiStemFromPath } from '#lib/wiki/wikilinks.js';
	import type { FilePreviewController } from '#lib/features/workspace/file-preview-controller.svelte.js';

	let { panel, inSource = false }: { panel: FilePreviewController; inSource?: boolean } =
		$props();
</script>

<section class="backlinks" class:in-source={inSource} aria-label="Backlinks">
	<h3 class="backlinks-title">Backlinks</h3>
	{#if panel.s.backlinksLoading}
		<p class="backlinks-empty">Loading backlinks…</p>
	{:else if panel.s.backlinks.length === 0}
		<p class="backlinks-empty">No backlinks yet.</p>
	{:else}
		<ul class="backlinks-list">
			{#each panel.s.backlinks as linkPath (linkPath)}
				<li>
					<button
						type="button"
						class="backlink-item"
						onclick={() => openWorkspaceFilePreview(toWikiUiPath(linkPath))}
					>
						{wikiStemFromPath(linkPath)}
						<span class="backlink-path">{linkPath}</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.backlinks {
		margin-top: var(--space-28);
		padding-top: var(--space-16);
		border-top: 1px solid var(--shadow-alpha-8);
	}

	.backlinks-title {
		margin: 0 0 var(--space-10);
		font-size: 12px;
		font-weight: 650;
		letter-spacing: 0.02em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.backlinks-empty {
		margin: 0;
		font-size: 13px;
		color: var(--text-muted);
	}

	.backlinks-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.backlink-item {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-2);
		width: 100%;
		border: none;
		border-radius: var(--radius-8);
		padding: var(--space-8) var(--space-10);
		background: var(--shadow-alpha-2);
		color: var(--text-primary, var(--color-111111));
		font-size: 13px;
		font-weight: 550;
		text-align: left;
		cursor: pointer;
	}

	.backlink-item:hover {
		background: var(--shadow-alpha-5);
	}

	.backlink-path {
		font-size: 11px;
		font-weight: 450;
		color: var(--text-muted);
	}
	.backlinks.in-source {
		flex: 0 0 auto;
		padding: 0 var(--space-18) var(--space-24);
	}
</style>
