<script lang="ts">
	import SettingsButton from '#lib/features/settings/components/SettingsButton.svelte';
	import { RefreshCw } from '@lucide/svelte';
	import type { JobsStatusFilter, JobsView } from '#lib/features/jobs/jobs-page.svelte.js';

	const STATUS_FILTERS: { id: JobsStatusFilter; label: string }[] = [
		{ id: 'all', label: 'All' },
		{ id: 'todo', label: 'Todo' },
		{ id: 'ongoing', label: 'Ongoing' },
		{ id: 'done', label: 'Done' }
	];

	let {
		view = $bindable(),
		statusFilter = $bindable(),
		loading,
		refreshing,
		onRefresh
	}: {
		view: JobsView;
		statusFilter: JobsStatusFilter;
		loading: boolean;
		refreshing: boolean;
		onRefresh: () => void;
	} = $props();
</script>

<header class="jobs-header">
	<div class="jobs-header-actions">
		<div class="view-toggle segment-group" role="group" aria-label="Switch view">
			<button
				type="button"
				class="view-btn segment-option"
				class:active={view === 'active'}
				aria-pressed={view === 'active'}
				onclick={() => (view = 'active')}
			>
				Active
			</button>
			<button
				type="button"
				class="view-btn segment-option"
				class:active={view === 'archived'}
				aria-pressed={view === 'archived'}
				onclick={() => (view = 'archived')}
			>
				Archived
			</button>
			<button
				type="button"
				class="view-btn segment-option"
				class:active={view === 'scheduled'}
				aria-pressed={view === 'scheduled'}
				onclick={() => (view = 'scheduled')}
			>
				Scheduled
			</button>
		</div>
		{#if view === 'active'}
			<div class="status-filters segment-group" role="group" aria-label="Filter by status">
				{#each STATUS_FILTERS as filter (filter.id)}
					<button
						type="button"
						class="status-filter segment-option"
						class:active={statusFilter === filter.id}
						aria-pressed={statusFilter === filter.id}
						onclick={() => (statusFilter = filter.id)}
					>
						{filter.label}
					</button>
				{/each}
			</div>
		{/if}
		<SettingsButton
			class="icon-only"
			aria-label="Refresh jobs"
			title="Refresh"
			disabled={loading || refreshing}
			onclick={onRefresh}
		>
			<RefreshCw size={14} class={refreshing ? 'spin' : ''} />
		</SettingsButton>
	</div>
</header>

<style>
	.jobs-header {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-12) var(--space-16);
		width: 100%;
		min-width: 0;
		flex-shrink: 0;
		margin-bottom: var(--space-16);
	}

	.jobs-header-actions {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		flex-shrink: 0;
		flex-wrap: wrap;
		justify-content: flex-end;
	}

	@media (max-width: 900px) {
		.jobs-header {
			flex-direction: column;
		}
	}

	@container main-pane (max-width: 760px) {
		.jobs-header {
			flex-direction: column;
			align-items: flex-start;
		}

		.jobs-header-actions {
			width: 100%;
			justify-content: flex-start;
		}
	}
</style>
