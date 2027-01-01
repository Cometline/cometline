<script lang="ts">
	import { Minus, Plus, RotateCcw } from '@lucide/svelte';

	let {
		filePath,
		mutating,
		canStage,
		canUnstage,
		canDiscard,
		hasDiff,
		actionError,
		onBack,
		onStage,
		onUnstage,
		onDiscard,
		onAddDiff
	}: {
		filePath: string;
		mutating: boolean;
		canStage: boolean;
		canUnstage: boolean;
		canDiscard: boolean;
		hasDiff: boolean;
		actionError: string | null;
		onBack?: () => void;
		onStage: () => unknown;
		onUnstage: () => unknown;
		onDiscard: () => void;
		onAddDiff: () => void;
	} = $props();
</script>

<header class="git-diff-header">
	<div class="git-diff-title-row">
		{#if onBack}
			<button type="button" class="git-diff-back" onclick={onBack}>← Files</button>
		{/if}
		<span class="git-diff-path" title={filePath}>{filePath}</span>
	</div>
	<div class="git-diff-actions">
		{#if canStage}
			<button
				type="button"
				class="git-diff-action"
				disabled={mutating}
				onclick={() => void onStage()}
				title="Stage"
			>
				<Plus size={14} />
				<span>Stage</span>
			</button>
		{/if}
		{#if canUnstage}
			<button
				type="button"
				class="git-diff-action"
				disabled={mutating}
				onclick={() => void onUnstage()}
				title="Unstage"
			>
				<Minus size={14} />
				<span>Unstage</span>
			</button>
		{/if}
		{#if canDiscard}
			<button
				type="button"
				class="git-diff-action danger"
				disabled={mutating}
				onclick={onDiscard}
				title="Discard"
			>
				<RotateCcw size={14} />
				<span>Discard</span>
			</button>
		{/if}
		{#if hasDiff}
			<button
				type="button"
				class="git-diff-action"
				onclick={onAddDiff}
				title="Add full file diff to chat"
			>
				<span>Add diff</span>
			</button>
		{/if}
	</div>
	{#if actionError}
		<p class="git-diff-action-error" role="alert">{actionError}</p>
	{/if}
</header>

<style>
	.git-diff-header {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		padding: var(--space-10) var(--space-12);
		border-bottom: 1px solid var(--border-subtle, var(--shadow-alpha-8));
	}

	.git-diff-title-row {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		min-width: 0;
	}

	.git-diff-back {
		flex: 0 0 auto;
	}

	.git-diff-path {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 13px;
		font-weight: 600;
		color: var(--text-primary, var(--color-111111));
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
	}

	.git-diff-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-6);
	}

	.git-diff-action {
		display: inline-flex;
		align-items: center;
		gap: var(--space-5);
		border: 1px solid var(--border-soft, var(--shadow-alpha-10));
		border-radius: var(--radius-7);
		padding: var(--space-4) var(--space-8);
		background: var(--surface-elevated, var(--panel-bg));
		color: var(--text-primary, var(--color-111111));
		font-size: 12px;
		font-weight: 550;
		cursor: pointer;
	}

	.git-diff-action:hover:not(:disabled) {
		border-color: var(--text-soft, var(--shadow-alpha-20));
	}

	.git-diff-action:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.git-diff-action.danger:hover:not(:disabled) {
		border-color: var(--crimson-alpha-35);
		color: var(--color-b91c1c);
	}

	.git-diff-action-error {
		margin: 0;
		font-size: 12px;
		color: var(--status-error, var(--color-b91c1c));
	}
</style>
