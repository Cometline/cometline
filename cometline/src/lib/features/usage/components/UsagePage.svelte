<script lang="ts">
	import { CircleDollarSign } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import {
		createUsagePageController,
		USAGE_PAGE_SIZE
	} from '#lib/features/usage/usage-page-controller.svelte.js';
	import UsageChartCard from './usage-page/UsageChartCard.svelte';
	import UsageEventsTable from './usage-page/UsageEventsTable.svelte';
	import UsageKpis from './usage-page/UsageKpis.svelte';
	import UsageToolbar from './usage-page/UsageToolbar.svelte';

	const controller = createUsagePageController();

	onMount(() => {
		controller.load();
	});
</script>

<div class="usage-page settings-ui">
	<UsageToolbar {controller} />

	{#if controller.error}
		<p class="usage-error">{controller.error}</p>
	{/if}

	<div class="usage-stack">
		{#if controller.loading && !controller.summary}
			<section class="usage-empty settings-panel-frame" aria-busy="true">
				<p>Loading…</p>
			</section>
		{:else if controller.summary && controller.summary.totals.tokens === 0}
			<section class="usage-empty settings-panel-frame">
				<CircleDollarSign size={28} stroke-width={1.6} />
				<h2>No usage yet</h2>
				<p>Usage is recorded from this version onward.</p>
			</section>
		{:else if controller.summary}
			<UsageKpis
				totals={controller.summary.totals}
				cacheReadTotal={controller.cacheReadTotal}
				cacheHit={controller.cacheHit}
			/>
			<UsageChartCard {controller} />
			<UsageEventsTable
				events={controller.events}
				offset={controller.offset}
				pageSize={USAGE_PAGE_SIZE}
				onExport={() => void controller.exportCsv()}
				onPage={(nextOffset) => void controller.refresh(nextOffset)}
			/>
		{/if}
	</div>
</div>

<style>
	.usage-page {
		display: flex;
		flex-direction: column;
		box-sizing: border-box;
		width: 100%;
		max-width: 100%;
		min-width: 0;
		height: 100%;
		min-height: 0;
		gap: var(--space-16);
		padding: var(--space-20) var(--space-24);
		overflow: auto;
	}

	.usage-stack,
	.usage-error,
	.usage-empty {
		width: 100%;
		min-width: 0;
		box-sizing: border-box;
	}

	.usage-error {
		margin: 0;
		padding-left: var(--space-14);
		font-size: 12px;
		line-height: 1.5;
	}

	.usage-error {
		color: var(--status-error);
	}

	.usage-stack {
		display: flex;
		flex-direction: column;
		flex: 1;
		gap: var(--space-16);
		min-height: 0;
	}

	.usage-empty {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--space-10);
		text-align: center;
		color: var(--text-muted);
	}

	.usage-empty h2 {
		margin: 0;
		font-size: 15px;
		color: var(--text-main);
	}

	@container main-pane (max-width: 760px) {
		.usage-page {
			padding: var(--space-16);
		}
	}
</style>
