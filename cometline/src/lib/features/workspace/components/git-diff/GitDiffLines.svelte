<script lang="ts">
	import type { HighlightedDiffLine } from '#lib/features/workspace/git-diff-highlight.js';

	let {
		lines,
		language
	}: {
		lines: HighlightedDiffLine[];
		language: string | null;
	} = $props();
</script>

<!-- eslint-disable svelte/no-at-html-tags -- highlightGitDiffLines escapes every token -->
<pre class="git-diff-body scrollbar-none" data-lang={language ?? ''}><code
		><!-- prettier-ignore -->{#each lines as line, i (i)}<span class="diff-line kind-{line.kind}">{#if line.prefix}<span class="diff-prefix">{line.prefix}</span>{/if}<span class="diff-code">{@html line.html}</span></span>{/each}</code
	></pre>

<style>
	.git-diff-body {
		flex: 1;
		min-height: 0;
		margin: 0;
		padding: var(--space-8) 0 var(--space-16);
		overflow: auto;
		font-size: 11.5px;
		line-height: 1.45;
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
		white-space: pre;
		user-select: text;
	}

	.diff-line {
		display: block;
		width: max-content;
		min-width: 100%;
		box-sizing: border-box;
		padding: 0 var(--space-12);
		white-space: pre;
	}

	.diff-prefix {
		display: inline;
	}

	.diff-code {
		display: inline;
	}

	.kind-meta,
	.kind-hunk,
	.kind-other {
		color: var(--text-muted);
	}

	.kind-add {
		background: var(--green-alpha-14);
	}

	.kind-add .diff-prefix {
		color: var(--status-success);
	}

	.kind-del {
		background: var(--red-alpha-14);
	}

	.kind-del .diff-prefix {
		color: var(--color-b91c1c);
	}

	.kind-ctx {
		color: var(--text-muted);
	}

	.kind-ctx .diff-prefix {
		color: var(--text-muted);
	}

	:global([data-theme='dark']) .kind-add,
	:global(.dark) .kind-add {
		background: var(--green-alpha-18);
	}

	:global([data-theme='dark']) .kind-add .diff-prefix,
	:global(.dark) .kind-add .diff-prefix {
		color: var(--color-86efac);
	}

	:global([data-theme='dark']) .kind-del,
	:global(.dark) .kind-del {
		background: var(--red-alpha-18);
	}

	:global([data-theme='dark']) .kind-del .diff-prefix,
	:global(.dark) .kind-del .diff-prefix {
		color: var(--color-fca5a5);
	}
</style>
