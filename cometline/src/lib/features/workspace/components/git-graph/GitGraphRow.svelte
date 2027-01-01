<script lang="ts">
	import { GitBranch, Tag } from '@lucide/svelte';
	import { type GitGraphCommit, type GitGraphRef } from '#lib/features/workspace/git-graph.js';

	let {
		commit,
		selected = false,
		headSha = '',
		onOpen,
		onCommitMenu,
		onRefMenu
	}: {
		commit: GitGraphCommit;
		selected?: boolean;
		headSha?: string;
		onOpen: () => void;
		onCommitMenu: (sha: string, event: MouseEvent) => void;
		onRefMenu: (ref: GitGraphRef, sha: string, event: MouseEvent) => void;
	} = $props();
</script>

<div
	class="git-graph-row"
	class:selected
	class:here={commit.sha === headSha}
	role="button"
	tabindex="0"
	onclick={onOpen}
	onkeydown={(event) => {
		if (event.key === 'Enter') onOpen();
	}}
	oncontextmenu={(event) => onCommitMenu(commit.sha, event)}
>
	<div class="summary">
		{#if commit.refs.length > 0}
			<div class="refs">
				{#each commit.refs as ref (`${ref.kind}:${ref.name}`)}
					<button
						type="button"
						class="ref"
						class:current={ref.current}
						class:tag={ref.kind === 'tag'}
						class:remote={ref.kind === 'remote'}
						class:head={ref.kind === 'head'}
						disabled={ref.kind === 'remote' || ref.kind === 'head'}
						title={ref.name}
						onclick={(event) => onRefMenu(ref, commit.sha, event)}
						oncontextmenu={(event) => onRefMenu(ref, commit.sha, event)}
					>
						{#if ref.kind === 'tag'}
							<Tag size={11} />
						{:else}
							<GitBranch size={11} />
						{/if}
						<span>{ref.name}</span>
					</button>
				{/each}
			</div>
		{/if}
		<span class="subject" title={commit.subject}>{commit.subject}</span>
	</div>

	<button
		type="button"
		class="meta sha"
		title={commit.sha}
		onclick={(event) => onCommitMenu(commit.sha, event)}
	>
		{commit.short_sha}
	</button>
</div>

<style>
	.git-graph-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 7ch;
		align-items: center;
		gap: var(--space-10);
		height: 28px;
		width: 100%;
		min-width: 0;
		padding: 0 var(--space-12) 0 var(--space-8);
	}

	.git-graph-row:hover,
	.git-graph-row.selected {
		background: color-mix(in srgb, var(--accent) 8%, transparent);
	}

	.git-graph-row.here {
		box-shadow: inset 2px 0 0 var(--accent);
	}

	.summary {
		display: flex;
		align-items: center;
		gap: var(--space-6);
		min-width: 0;
		overflow: hidden;
	}

	.refs {
		display: flex;
		flex: 0 1 auto;
		flex-wrap: nowrap;
		gap: var(--space-4);
		min-width: 0;
		overflow: hidden;
	}

	.ref {
		display: inline-flex;
		align-items: center;
		gap: var(--space-4);
		min-width: 0;
		max-width: 12em;
		flex: 0 1 auto;
		border: 1px solid color-mix(in srgb, var(--accent) 28%, var(--border-soft));
		border-radius: var(--radius-6);
		padding: 0 var(--space-6);
		background: color-mix(in srgb, var(--accent) 14%, var(--panel-bg));
		color: var(--text-main);
		font-size: 11px;
		line-height: 18px;
		cursor: pointer;
	}

	.ref span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ref.current {
		background: color-mix(in srgb, var(--accent) 78%, var(--text-main));
		border-color: transparent;
		color: var(--panel-bg);
	}

	.ref.tag {
		background: color-mix(in srgb, var(--status-warning) 16%, var(--panel-bg));
		border-color: color-mix(in srgb, var(--status-warning) 35%, var(--border-soft));
	}

	.ref.remote,
	.ref.head {
		background: color-mix(in srgb, var(--accent) 8%, var(--panel-bg));
		color: var(--text-main);
		cursor: default;
	}

	.ref.head {
		border-color: var(--accent);
		font-weight: 650;
	}

	.subject {
		flex: 1 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 13px;
		color: var(--text-main);
	}

	.meta {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 12px;
		color: var(--text-muted);
	}

	.sha {
		overflow: hidden;
		text-align: right;
		white-space: nowrap;
		border: none;
		background: transparent;
		padding: 0;
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
		cursor: pointer;
	}
</style>
