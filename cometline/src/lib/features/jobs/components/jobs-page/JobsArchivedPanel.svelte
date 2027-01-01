<script lang="ts">
	import type { JobResource } from '#lib/client/cometmind.js';
	import JobCard from '../JobCard.svelte';

	let {
		archivedJobs,
		selectedJobId,
		onSelectJob
	}: {
		archivedJobs: JobResource[];
		selectedJobId: string | null;
		onSelectJob: (job: JobResource) => void;
	} = $props();
</script>

<section class="archived-panel settings-panel-frame">
	<header class="archived-header">
		<h2>Archived</h2>
		<span class="archived-count">{archivedJobs.length}</span>
	</header>
	{#if archivedJobs.length === 0}
		<p class="jobs-muted">No archived jobs.</p>
	{:else}
		<div class="archived-list scrollbar-none">
			{#each archivedJobs as job (job.id)}
				<JobCard
					{job}
					selected={selectedJobId === job.id}
					onclick={() => onSelectJob(job)}
				/>
			{/each}
		</div>
	{/if}
</section>

<style>
	.jobs-muted {
		margin: 0;
		font-size: 12px;
		color: var(--text-muted);
	}

	.archived-panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
		min-height: 0;
		height: 100%;
		padding: var(--space-14);
		overflow: hidden;
	}

	.archived-header {
		display: flex;
		align-items: center;
		gap: var(--space-8);
	}

	.archived-header h2 {
		margin: 0;
		font-size: 14px;
		font-weight: 650;
	}

	.archived-count {
		font-size: 11px;
		font-weight: 600;
		padding: var(--space-2) var(--space-7);
		border-radius: var(--radius-pill);
		background: var(--ink-alpha-6);
		color: var(--text-muted);
	}

	.archived-list {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
		gap: var(--space-10);
		overflow-y: auto;
		min-height: 0;
		padding-right: var(--space-2);
	}
</style>
