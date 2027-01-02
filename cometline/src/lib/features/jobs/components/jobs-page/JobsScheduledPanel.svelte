<script lang="ts">
	import SettingsButton from '#lib/features/settings/components/SettingsButton.svelte';
	import { CalendarClock, LoaderCircle, Pencil, Play, Plus, Trash2, X } from '@lucide/svelte';
	import {
		formatClock,
		nextRunLabel,
		scheduleLabel
	} from '#lib/features/jobs/jobs-page-format.js';
	import type { JobsScheduleController } from '#lib/features/jobs/jobs-page-schedule.svelte.js';
	import JobsScheduleForm from './JobsScheduleForm.svelte';

	let {
		schedule,
		saving,
		nowMs
	}: {
		schedule: JobsScheduleController;
		saving: boolean;
		nowMs: number;
	} = $props();
</script>

<section class="scheduled-panel settings-panel-frame">
	<header class="scheduled-header">
		<h2>Scheduled</h2>
		<div class="scheduled-header-actions">
			{#if schedule.showForm}
				<SettingsButton onclick={schedule.cancelForm}>
					<X size={14} />
					Cancel
				</SettingsButton>
				<SettingsButton
					type="submit"
					variant="primary"
					form="schedule-job-form"
					disabled={saving || !schedule.description.trim()}
				>
					{#if saving}
						<LoaderCircle size={14} class="spin" />
					{/if}
					{schedule.editingId ? 'Save schedule' : 'Create schedule'}
				</SettingsButton>
			{:else}
				<SettingsButton onclick={schedule.openNewForm}>
					<Plus size={14} />
					Schedule job
				</SettingsButton>
			{/if}
		</div>
	</header>

	{#if schedule.showForm}
		<JobsScheduleForm {schedule} />
	{/if}

	{#if !schedule.showForm}
		{#if schedule.scheduledJobs.length === 0}
			<p class="jobs-muted">No scheduled jobs. Create one to defer work.</p>
		{:else}
			<div class="scheduled-list scrollbar-none">
				{#each schedule.scheduledJobs as job (job.id)}
					<div class="scheduled-card" class:disabled={!job.enabled}>
						<div class="scheduled-card-main">
							<strong title={job.description}>{job.description}</strong>
							<div class="scheduled-card-meta">
								<span class="chip">
									<CalendarClock size={11} />
									{scheduleLabel(job)}
								</span>
								<span
									class="chip"
									class:overdue={job.enabled && job.next_run_at <= nowMs}
								>
									{job.enabled && job.next_run_at <= nowMs
										? ''
										: 'Next: '}{nextRunLabel(job, nowMs)}
								</span>
								{#if job.last_run_at}
									<span class="chip">Last: {formatClock(job.last_run_at)}</span>
								{/if}
							</div>
						</div>
						<div class="scheduled-card-actions">
							{#if job.enabled}
								<button
									type="button"
									title="Run now"
									disabled={saving}
									onclick={() => void schedule.handleRunScheduled(job)}
								>
									<Play size={14} />
									Run
								</button>
							{/if}
							<button
								type="button"
								title="Edit"
								onclick={() => schedule.editScheduled(job)}
							>
								<Pencil size={14} />
								Edit
							</button>
							<button
								type="button"
								title={job.enabled ? 'Disable' : 'Enable'}
								onclick={() => void schedule.handleToggleScheduled(job)}
							>
								{job.enabled ? 'Disable' : 'Enable'}
							</button>
							<button
								type="button"
								class="danger"
								title="Delete"
								onclick={() => void schedule.handleDeleteScheduled(job)}
							>
								<Trash2 size={14} />
								Delete
							</button>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	{/if}
</section>

<style>
	.jobs-muted {
		margin: 0;
		font-size: 12px;
		color: var(--text-muted);
	}

	@container main-pane (max-width: 760px) {
		.scheduled-header {
			flex-direction: column;
			align-items: flex-start;
		}

		.scheduled-header-actions {
			width: 100%;
			justify-content: flex-start;
		}

		.scheduled-card {
			flex-direction: column;
		}

		.scheduled-card-actions {
			width: 100%;
			flex-direction: row;
			flex-wrap: wrap;
		}
	}

	.scheduled-panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
		min-height: 0;
		height: 100%;
		padding: var(--space-14);
		overflow: hidden;
	}

	.scheduled-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-8);
	}

	.scheduled-header-actions {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		flex-wrap: wrap;
		justify-content: flex-end;
	}

	.scheduled-header h2 {
		margin: 0;
		font-size: 14px;
		font-weight: 650;
	}

	.scheduled-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-10);
		overflow-y: auto;
		min-height: 0;
		padding-right: var(--space-2);
	}

	.scheduled-card {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: var(--space-10);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-10);
		background: var(--panel-bg);
		padding: var(--space-10) var(--space-12);
	}

	.scheduled-card.disabled {
		opacity: 0.55;
	}

	.scheduled-card-main {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--space-6);
		min-width: 0;
	}

	.scheduled-card-main strong {
		font-size: 12px;
		line-height: 1.45;
		color: var(--text-main);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		word-break: break-word;
	}

	.scheduled-card-meta {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-5);
	}

	.chip {
		display: inline-flex;
		align-items: center;
		gap: var(--space-3);
		font-size: 10px;
		font-weight: 600;
		padding: var(--space-2) var(--space-7);
		border-radius: var(--radius-pill);
		background: var(--ink-alpha-6);
		color: var(--text-muted);
	}

	.chip.overdue {
		background: var(--ochre-alpha-12);
		color: var(--status-warning);
	}

	.scheduled-card-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-6);
	}

	.scheduled-card-actions button.danger {
		color: var(--danger, var(--status-error));
	}

	.scheduled-card-actions button:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
</style>
