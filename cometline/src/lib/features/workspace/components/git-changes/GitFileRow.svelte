<script lang="ts">
	import { Copy, Minus, Plus, RotateCcw } from '@lucide/svelte';
	import FileTypeIcon from '#lib/features/workspace/components/FileTypeIcon.svelte';
	import {
		gitFileDir,
		gitFileName,
		gitStatusBadge,
		type GitChangesSectionKind,
		type GitFile
	} from '#lib/features/workspace/git-changes-browser.js';

	let {
		file,
		section,
		mutating,
		copied,
		onOpen,
		onStage,
		onUnstage,
		onDiscard,
		onCopy
	}: {
		file: GitFile;
		section: GitChangesSectionKind;
		mutating: boolean;
		copied: boolean;
		onOpen: (path: string) => void;
		onStage: (path: string) => unknown;
		onUnstage: (path: string) => unknown;
		onDiscard: (path: string) => void;
		onCopy: (path: string) => unknown;
	} = $props();
</script>

<li class="git-file-row" title={file.path}>
	<button type="button" class="git-file-main" onclick={() => onOpen(file.path)}>
		<span class="git-file-icon" aria-hidden="true">
			<FileTypeIcon path={file.path} size={16} />
		</span>
		<span class="git-file-labels">
			<span class="git-file-name">{gitFileName(file.path)}</span>
			{#if gitFileDir(file.path)}
				<span class="git-file-dir">{gitFileDir(file.path)}</span>
			{/if}
		</span>
	</button>
	<span class="git-row-actions">
		{#if section === 'changes'}
			<button
				type="button"
				class="git-icon-btn"
				title="Stage"
				aria-label="Stage"
				disabled={mutating}
				onclick={() => void onStage(file.path)}
			>
				<Plus size={13} />
			</button>
			<button
				type="button"
				class="git-icon-btn danger"
				title="Discard"
				aria-label="Discard"
				disabled={mutating}
				onclick={() => onDiscard(file.path)}
			>
				<RotateCcw size={13} />
			</button>
		{:else}
			<button
				type="button"
				class="git-icon-btn"
				title="Unstage"
				aria-label="Unstage"
				disabled={mutating}
				onclick={() => void onUnstage(file.path)}
			>
				<Minus size={13} />
			</button>
		{/if}
		<button
			type="button"
			class="git-icon-btn"
			title={copied ? 'Copied' : 'Copy path'}
			aria-label="Copy path"
			onclick={() => void onCopy(file.path)}
		>
			<Copy size={13} />
		</button>
	</span>
	<span
		class="git-badge"
		class:untracked={file.untracked}
		class:deleted={file.status === 'deleted'}
		class:added={file.status === 'added' || file.untracked}
		aria-label={file.status}
	>
		{gitStatusBadge(file)}
	</span>
</li>

<style>
	.git-file-row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		width: 100%;
		border-radius: var(--radius-8);
		padding: 0 var(--space-4) 0 0;
		color: var(--text-primary, var(--color-111111));
		font-size: 13px;
		transition:
			background-color var(--duration-fast, 150ms) var(--ease-smooth, ease),
			box-shadow var(--duration-fast, 150ms) var(--ease-smooth, ease);
	}

	.git-file-row:hover {
		background: var(--session-row-bg-hover, var(--shadow-alpha-4));
		box-shadow: inset 0 0 0 1px var(--session-row-ring, var(--shadow-alpha-6));
	}

	.git-file-row:hover .git-row-actions {
		opacity: 1;
	}

	.git-file-main {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		flex: 1;
		min-width: 0;
		border: none;
		border-radius: var(--radius-8);
		padding: var(--space-6) var(--space-6) var(--space-6) var(--space-8);
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.git-file-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: 0 0 16px;
		width: 16px;
		height: 16px;
	}

	.git-file-labels {
		display: flex;
		align-items: baseline;
		gap: var(--space-6);
		flex: 1;
		min-width: 0;
		overflow: hidden;
	}

	.git-file-name {
		flex: 0 1 auto;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 13px;
		color: var(--text-primary, var(--color-111111));
	}

	.git-file-dir {
		flex: 1 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 11px;
		color: var(--text-muted);
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
	}

	.git-badge {
		flex: 0 0 auto;
		min-width: 18px;
		margin-left: var(--space-2);
		padding: 0 var(--space-2);
		text-align: center;
		font-size: 11px;
		font-weight: 700;
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
		color: var(--pinned-group-color);
	}

	.git-badge.untracked,
	.git-badge.added {
		color: var(--status-success);
	}

	.git-badge.deleted {
		color: var(--color-b91c1c);
	}

	.git-row-actions {
		display: inline-flex;
		gap: var(--space-1);
		opacity: 0;
		flex: 0 0 auto;
	}

	.git-icon-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		border: none;
		border-radius: var(--radius-5);
		background: transparent;
		color: var(--text-muted);
		cursor: pointer;
	}

	.git-icon-btn:hover:not(:disabled) {
		background: var(--shadow-alpha-6);
		color: var(--text-primary, var(--color-111111));
	}

	.git-icon-btn.danger:hover:not(:disabled) {
		color: var(--color-b91c1c);
		background: var(--red-alpha-10);
	}

	.git-icon-btn:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}
</style>
