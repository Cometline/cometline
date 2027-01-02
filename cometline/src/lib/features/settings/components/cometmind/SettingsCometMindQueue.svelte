<script lang="ts">
	import SettingsField from '../SettingsField.svelte';
	import SettingsSection from '../SettingsSection.svelte';
	import SettingsToggle from '../SettingsToggle.svelte';
	import type { CometMindSettings } from '#lib/cometmind-settings.js';

	let { cometmind = $bindable() }: { cometmind: CometMindSettings } = $props();
</script>

<SettingsSection
	inline
	title="Jobs"
	description="Global work queue notifications and lease timing."
>
	<SettingsToggle
		label="Job notifications"
		description="Show desktop alerts when jobs are claimed or completed."
		bind:checked={cometmind.jobs.notifications.enabled}
	/>
	<SettingsToggle
		label="Notify on claimed"
		description="Alert when a job is claimed by a session."
		bind:checked={cometmind.jobs.notifications.onClaimed}
		disabled={!cometmind.jobs.notifications.enabled}
	/>
	<SettingsToggle
		label="Notify on completed"
		description="Alert when a job is marked done."
		bind:checked={cometmind.jobs.notifications.onCompleted}
		disabled={!cometmind.jobs.notifications.enabled}
	/>
	<SettingsToggle
		label="Notify on released"
		description="Alert when an ongoing job returns to todo."
		bind:checked={cometmind.jobs.notifications.onReleased}
		disabled={!cometmind.jobs.notifications.enabled}
	/>
	<SettingsToggle
		label="Notify on blocked"
		description="Alert when a job is blocked after repeated failures."
		bind:checked={cometmind.jobs.notifications.onBlocked}
		disabled={!cometmind.jobs.notifications.enabled}
	/>
	<SettingsField label="Lease duration (minutes)">
		<input type="number" min="1" step="1" bind:value={cometmind.jobs.leaseMinutes} />
	</SettingsField>
	<SettingsField label="Reconcile interval (seconds)">
		<input
			type="number"
			min="30"
			step="1"
			bind:value={cometmind.jobs.reconcileIntervalSeconds}
		/>
	</SettingsField>
	<SettingsField label="Deleted job purge (days)">
		<input type="number" min="0" step="1" bind:value={cometmind.jobs.deletedPurgeDays} />
		<p class="settings-field-hint">Set to 0 to keep soft-deleted jobs.</p>
	</SettingsField>
	<SettingsField label="Auto-archive completed jobs (days)">
		<input type="number" min="0" step="1" bind:value={cometmind.jobs.doneArchiveDays} />
		<p class="settings-field-hint">
			Moves completed jobs out of the active Done column after this many days. Set to 0 to
			keep completed jobs visible.
		</p>
	</SettingsField>
	<SettingsField label="Archived job purge (days)">
		<input type="number" min="0" step="1" bind:value={cometmind.jobs.archivedPurgeDays} />
		<p class="settings-field-hint">
			Hard-deletes archived jobs older than this many days. Set to 0 to keep archived jobs
			indefinitely.
		</p>
	</SettingsField>
	<SettingsField label="Stale ongoing review (minutes)">
		<input type="number" min="1" step="1" bind:value={cometmind.jobs.staleReviewMinutes} />
		<p class="settings-field-hint">
			Jobs stuck in ongoing longer than this are logged as stale during maintenance.
		</p>
	</SettingsField>
	<SettingsField label="Max consecutive failures">
		<input type="number" min="1" step="1" bind:value={cometmind.jobs.maxConsecutiveFailures} />
	</SettingsField>
	<SettingsField label="Retry cooldown (minutes)">
		<input type="number" min="1" step="1" bind:value={cometmind.jobs.retryCooldownMinutes} />
	</SettingsField>
	<SettingsField label="Max retry cooldown (minutes)">
		<input type="number" min="1" step="1" bind:value={cometmind.jobs.maxRetryCooldownMinutes} />
	</SettingsField>
</SettingsSection>

<SettingsSection inline title="Autonomous jobs">
	{#snippet description()}Let CometMind claim and run ready jobs on its own, without a human
		opening a chat session first. Off by default.{/snippet}

	<SettingsToggle
		label="Enable autonomous job pickup"
		description="A background worker polls the job queue and executes ready jobs automatically."
		bind:checked={cometmind.autonomy.enabled}
	/>
	<SettingsField label="Max concurrent jobs">
		<input
			type="number"
			min="1"
			step="1"
			bind:value={cometmind.autonomy.maxConcurrent}
			disabled={!cometmind.autonomy.enabled}
		/>
	</SettingsField>
	<SettingsField label="Poll interval (seconds)">
		<input
			type="number"
			min="5"
			step="1"
			bind:value={cometmind.autonomy.pollIntervalSeconds}
			disabled={!cometmind.autonomy.enabled}
		/>
	</SettingsField>
</SettingsSection>

<SettingsSection
	inline
	title="Scheduler"
	description="Materialize deferred and recurring scheduled jobs into the job queue. Off by default."
>
	<SettingsToggle
		label="Enable scheduler"
		description="A background ticker polls for due scheduled jobs and creates normal job entries."
		bind:checked={cometmind.scheduler.enabled}
	/>
	<SettingsField label="Poll interval (seconds)">
		<input
			type="number"
			min="10"
			step="1"
			bind:value={cometmind.scheduler.pollIntervalSeconds}
			disabled={!cometmind.scheduler.enabled}
		/>
	</SettingsField>
</SettingsSection>
