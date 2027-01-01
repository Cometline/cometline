<script lang="ts">
	import type { JobResource } from '#lib/client/cometmind.js';
	import { truncateWorkspacePath } from '#lib/features/jobs/group-jobs.js';

	let {
		job,
		selected = false,
		onclick
	}: {
		job: JobResource;
		selected?: boolean;
		onclick?: () => void;
	} = $props();

	const progressPreview = $derived(job.progress?.trim().split('\n')[0] ?? '');
</script>

<button
	type="button"
	class="job-card"
	class:selected
	aria-pressed={selected}
	onclick={() => onclick?.()}
>
	<div class="job-card-top">
		<p class="job-card-title">{job.description}</p>
	</div>

	{#if job.status === 'blocked' || job.workspace_path || job.assigned_session_id || progressPreview}
		<div class="job-card-chips">
			{#if job.status === 'blocked'}
				<span class="job-chip blocked">Blocked after {job.failure_count} failures</span>
			{/if}
			{#if job.workspace_path}
				<span class="job-chip" title={job.workspace_path}>
					{truncateWorkspacePath(job.workspace_path)}
				</span>
			{/if}
			{#if job.assigned_session_id}
				<span class="job-chip">Assigned {job.assigned_session_id.slice(0, 8)}</span>
			{/if}
			{#if progressPreview}
				<span class="job-chip progress" title={job.progress}>{progressPreview}</span>
			{/if}
		</div>
	{/if}
</button>

<style>
	.job-card {
		width: 100%;
		text-align: left;
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-12);
		background: var(--surface-alpha-82);
		padding: var(--space-10) var(--space-12);
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		cursor: pointer;
		transition:
			background var(--duration-fast) var(--ease-smooth),
			border-color var(--duration-fast) var(--ease-smooth),
			box-shadow var(--duration-fast) var(--ease-smooth);
		box-shadow: 0 4px 14px var(--ink-alpha-4);
	}

	.job-card:hover {
		background: var(--surface-alpha-96);
		border-color: color-mix(in srgb, var(--accent) 24%, var(--border-soft));
	}

	.job-card.selected {
		border-color: var(--pane-focus-border);
		box-shadow: var(--shadow-card);
	}

	.job-card-top {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-8);
	}

	.job-card-title {
		margin: 0;
		font-size: 13px;
		font-weight: 600;
		line-height: 1.45;
		color: var(--text-main);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.job-card-chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-4);
	}

	.job-chip {
		font-size: 10px;
		line-height: 1.3;
		padding: var(--space-3) var(--space-7);
		border-radius: var(--radius-pill);
		background: var(--ink-alpha-6);
		color: var(--text-muted);
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.job-chip.progress {
		max-width: 100%;
	}

	.job-chip.blocked {
		background: color-mix(in srgb, var(--status-error) 12%, transparent);
		color: var(--status-error);
	}
</style>
