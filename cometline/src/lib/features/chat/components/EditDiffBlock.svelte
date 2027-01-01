<script lang="ts">
	import type { DiffArtifact } from '#lib/tools/parse-edit-diff.js';

	let { diff }: { diff: DiffArtifact } = $props();
</script>

<div class="edit-diff">
	{#if diff.summary}
		<p class="edit-diff-summary">{diff.summary}</p>
	{/if}
	<pre class="edit-diff-body scrollbar-none"><code
			>{#each diff.lines as line, i (i)}<span class="diff-line kind-{line.kind}"
					>{line.text}
</span>{/each}</code
		></pre>
</div>

<style>
	.edit-diff {
		display: flex;
		flex-direction: column;
		gap: var(--space-6);
	}

	.edit-diff-summary {
		margin: 0;
		font-size: 12px;
		font-weight: 500;
		color: var(--text-primary, var(--text));
	}

	.edit-diff-body {
		margin: 0;
		font-size: 11.5px;
		line-height: 1.45;
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
		white-space: pre;
		overflow: auto;
		max-height: 280px;
		border-radius: var(--radius-8);
		border: 1px solid var(--border-soft);
		background: var(--ink-alpha-4);
		padding: var(--space-6) 0;
		color: inherit;
	}

	.diff-line {
		display: block;
		width: max-content;
		min-width: 100%;
		box-sizing: border-box;
		padding: 0 var(--space-10);
		white-space: pre;
	}

	.kind-meta,
	.kind-hunk {
		color: var(--text-muted);
	}

	.kind-add {
		color: var(--status-success);
		background: var(--green-alpha-14);
	}

	.kind-del {
		color: var(--color-b91c1c);
		background: var(--red-alpha-14);
	}

	.kind-ctx,
	.kind-other {
		color: var(--text-muted);
	}

	:global([data-theme='dark']) .kind-add,
	:global(.dark) .kind-add {
		color: var(--color-86efac);
		background: var(--green-alpha-18);
	}

	:global([data-theme='dark']) .kind-del,
	:global(.dark) .kind-del {
		color: var(--color-fca5a5);
		background: var(--red-alpha-18);
	}
</style>
