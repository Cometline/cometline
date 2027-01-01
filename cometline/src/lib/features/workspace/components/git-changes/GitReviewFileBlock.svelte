<script lang="ts">
	import {
		ChevronDown,
		ChevronRight,
		Loader,
		MessageSquarePlus,
		Minus,
		Plus,
		RotateCcw
	} from '@lucide/svelte';
	import ConfirmActionModal from '#lib/components/ConfirmActionModal.svelte';
	import SelectionAddToChat from '#lib/components/SelectionAddToChat.svelte';
	import FileTypeIcon from '#lib/features/workspace/components/FileTypeIcon.svelte';
	import GitDiffLines from '#lib/features/workspace/components/git-diff/GitDiffLines.svelte';
	import {
		gitFileDir,
		gitFileName,
		type GitReviewFile
	} from '#lib/features/workspace/git-changes-browser.js';
	import { createGitReviewFileController } from '#lib/features/workspace/git-review-file.svelte.js';

	let {
		workspacePath,
		file,
		active,
		onMutated
	}: {
		workspacePath: string;
		file: GitReviewFile;
		active: boolean;
		onMutated?: () => unknown;
	} = $props();

	const review = createGitReviewFileController({
		getWorkspacePath: () => workspacePath,
		getFile: () => file,
		getActive: () => active,
		getOnMutated: () => onMutated
	});
</script>

<article
	class="review-file"
	class:review-file-staged={file.section === 'staged'}
	class:collapsed={!review.open}
>
	<header class="review-file-header">
		<button
			type="button"
			class="review-toggle section-trigger"
			onclick={review.toggle}
			aria-expanded={review.open}
		>
			<span class="review-chevron">
				{#if review.open}
					<ChevronDown size={13} />
				{:else}
					<ChevronRight size={13} />
				{/if}
			</span>
			<span class="review-icon" aria-hidden="true">
				<FileTypeIcon path={file.path} size={16} />
			</span>
			<span class="review-name" title={file.path}>{gitFileName(file.path)}</span>
			{#if gitFileDir(file.path)}
				<span class="review-dir" title={file.path}>{gitFileDir(file.path)}</span>
			{/if}
		</button>
		<div class="review-actions">
			<button
				type="button"
				class="review-action git-header-action"
				title="Add diff to chat"
				aria-label="Add diff to chat"
				disabled={!review.hasDiff}
				onclick={review.addDiffToChat}
			>
				<MessageSquarePlus size={13} />
			</button>
			{#if file.section === 'staged'}
				<button
					type="button"
					class="review-action git-header-action"
					title="Unstage"
					disabled={review.mutating}
					onclick={() => void review.unstage()}
				>
					<Minus size={13} />
				</button>
			{:else}
				<button
					type="button"
					class="review-action git-header-action"
					title="Stage"
					disabled={review.mutating}
					onclick={() => void review.stage()}
				>
					<Plus size={13} />
				</button>
				<button
					type="button"
					class="review-action git-header-action danger"
					title="Discard"
					disabled={review.mutating}
					onclick={review.requestDiscard}
				>
					<RotateCcw size={13} />
				</button>
			{/if}
		</div>
	</header>

	{#if review.open}
		{#if !active}
			<p class="review-note">Scroll to load this diff.</p>
		{:else if review.loading && !review.loaded}
			<p class="review-note">
				<Loader size={13} class="spin" />
				Loading diff…
			</p>
		{:else if review.error}
			<p class="review-note error">{review.error}</p>
		{:else if review.binary || review.empty || review.lines.length === 0}
			<p class="review-note">
				{review.message || (review.binary ? 'Binary file.' : 'No diff in this scope.')}
			</p>
		{:else}
			<div
				class="review-diff"
				role="textbox"
				aria-readonly="true"
				aria-multiline="true"
				aria-label="File diff"
				tabindex="0"
				onmouseup={review.onDiffMouseUp}
			>
				<GitDiffLines lines={review.lines} language={review.language} />
				{#if review.truncated}
					<p class="review-note">{review.message || 'Diff truncated.'}</p>
				{/if}
			</div>
		{/if}
		{#if review.actionError}
			<p class="review-note error">{review.actionError}</p>
		{/if}
	{/if}
	{#if review.selectionPopup}
		<SelectionAddToChat
			position={{ top: review.selectionPopup.top, left: review.selectionPopup.left }}
			onAdd={review.addSelection}
			onDismiss={review.clearSelection}
		/>
	{/if}
</article>

<ConfirmActionModal
	open={review.discardOpen}
	title="Discard local changes?"
	description={`Discard changes to “${file.path}”? Tracked files restore to HEAD. Untracked files are deleted. This cannot be undone.`}
	confirmLabel="Discard"
	onCancel={review.cancelDiscard}
	onConfirm={() => void review.confirmDiscard()}
/>

<style>
	.review-file {
		display: flex;
		flex-direction: column;
		border-radius: var(--radius-8);
		border: 1px solid var(--border-subtle, var(--shadow-alpha-8));
		background: var(--panel-bg);
		overflow: hidden;
	}

	.review-file-staged {
		--review-accent: var(--hero-composer-glow-color, var(--accent));
	}

	.review-file-header {
		position: sticky;
		top: 0;
		z-index: 1;
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: 0 var(--space-2) 0 0;
		background: var(--panel-bg);
		border-radius: var(--radius-7) var(--radius-7) 0 0;
	}

	.collapsed .review-file-header {
		border-radius: var(--radius-7);
	}

	.review-toggle {
		flex: 1;
		min-width: 0;
		padding: var(--space-6) var(--space-8);
		color: var(--text-primary, var(--color-111111));
	}

	.review-chevron {
		display: grid;
		place-items: center;
		flex: 0 0 auto;
		color: var(--workspace-inactive-color, var(--workspace-group-color));
	}

	.review-file-staged .review-chevron {
		color: var(--review-accent);
	}

	.review-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: 0 0 16px;
		width: 16px;
		height: 16px;
	}

	.review-name {
		flex: 0 1 auto;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 13px;
		color: var(--text-primary, var(--color-111111));
	}

	.review-dir {
		flex: 1 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 11px;
		color: var(--text-muted);
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
	}

	.review-actions {
		display: flex;
		gap: var(--space-1);
		flex: 0 0 auto;
		margin-right: var(--space-2);
	}

	.review-file-staged .review-action:hover:not(:disabled) {
		background: color-mix(in srgb, var(--review-accent) 20%, transparent);
		color: var(--review-accent);
	}

	.review-diff :global(.git-diff-body) {
		flex: none;
		overflow: visible;
		max-height: none;
		padding-bottom: var(--space-8);
	}

	.review-note {
		display: flex;
		align-items: center;
		gap: var(--space-6);
		margin: 0;
		padding: var(--space-8) var(--space-14) var(--space-12);
		font-size: 12px;
		color: var(--text-muted);
	}

	.review-note.error {
		color: var(--status-error, var(--color-b91c1c));
	}

	.review-note :global(.spin) {
		animation: review-spin 0.7s linear infinite;
	}

	@keyframes review-spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
