<script lang="ts">
	import SettingsButton from '../SettingsButton.svelte';
	import SettingsField from '../SettingsField.svelte';
	import SettingsSection from '../SettingsSection.svelte';
	import { FolderOpen } from '@lucide/svelte';
	import SettingsToggle from '../SettingsToggle.svelte';
	import type { CometMindSettings } from '#lib/cometmind-settings.js';
	import type { ProviderConfig } from '#lib/types.js';

	let {
		cometmind = $bindable(),
		allowedUsersText = $bindable(),
		allowedChannelsText = $bindable(),
		providers,
		discordProvider,
		discordModels,
		gatewayRunning,
		gatewayBusy,
		onPickWorkspace,
		setDiscordProvider,
		setDiscordModel,
		onDiscordGatewayToggle,
		syncListsFromText,
		useCurrentWorkspace
	}: {
		cometmind: CometMindSettings;
		allowedUsersText: string;
		allowedChannelsText: string;
		providers: ProviderConfig[];
		discordProvider: ProviderConfig | undefined;
		discordModels: string[];
		gatewayRunning: boolean;
		gatewayBusy: boolean;
		onPickWorkspace?: () => void | Promise<void>;
		setDiscordProvider: (providerId: string) => void;
		setDiscordModel: (modelId: string) => void;
		onDiscordGatewayToggle: (enabled: boolean) => void;
		syncListsFromText: () => void;
		useCurrentWorkspace: () => void;
	} = $props();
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

<!-- Discord gateway fields moved to the persona Agent filter. -->
<SettingsSection inline title="Discord gateway" hidden>
	{#snippet description()}Runs <code>cometmind gateway run --platform discord</code> while
		Cometline is open. Settings are saved to
		<code>~/.cometmind/cometline-settings.json</code>.{/snippet}

	<div class="gateway-runtime">
		<SettingsToggle
			label="Run Discord gateway"
			description="Start the Discord bot automatically while this app is running."
			bind:checked={cometmind.gateway.discord.enabled}
			disabled={gatewayBusy || !window.electronAPI?.setDiscordGatewayEnabled}
			onchange={onDiscordGatewayToggle}
		/>
		<p class="gateway-status" class:running={gatewayRunning}>
			Status: {gatewayRunning ? 'Running' : 'Stopped'}
		</p>
	</div>
	<SettingsField label="Bot Token">
		<input
			type="password"
			bind:value={cometmind.gateway.discord.botToken}
			placeholder="Paste from Discord Developer Portal"
			spellcheck="false"
			autocomplete="off"
		/>
	</SettingsField>
	<SettingsField label="Default provider">
		<select
			value={cometmind.gateway.discord.providerId || discordProvider?.id || ''}
			onchange={(e) => setDiscordProvider(e.currentTarget.value)}
		>
			{#each providers as provider (provider.id)}
				<option value={provider.id}>{provider.name}</option>
			{/each}
		</select>
	</SettingsField>
	<SettingsField label="Default model">
		<select
			value={cometmind.gateway.discord.modelId || discordModels[0] || ''}
			onchange={(e) => setDiscordModel(e.currentTarget.value)}
		>
			{#each discordModels as model (model)}
				<option value={model}>{model}</option>
			{/each}
		</select>
		<p class="settings-field-hint">
			Used for new Discord / thread sessions. Falls back to the global CometMind model when
			empty.
		</p>
	</SettingsField>
	<SettingsField label="Workspace path (repo for the gateway)">
		<div class="path-row">
			<input
				type="text"
				bind:value={cometmind.gateway.discord.workspacePath}
				placeholder="/path/to/cometline-release"
				spellcheck="false"
			/>
			<SettingsButton type="button" onclick={useCurrentWorkspace}
				>Current workspace</SettingsButton
			>
			{#if onPickWorkspace}
				<SettingsButton
					class="icon-only"
					type="button"
					aria-label="Choose folder"
					onclick={onPickWorkspace}
				>
					<FolderOpen size={14} />
				</SettingsButton>
			{/if}
		</div>
	</SettingsField>
	<SettingsField label="Allowed user IDs (one per line)">
		<textarea
			bind:value={allowedUsersText}
			oninput={syncListsFromText}
			onchange={syncListsFromText}
			onblur={syncListsFromText}
			rows="3"
			placeholder="123456789012345678"
			spellcheck="false"
		></textarea>
	</SettingsField>
	<SettingsField
		label="Allowed channel IDs (one per line; leave empty for no channel restriction)"
	>
		<textarea
			bind:value={allowedChannelsText}
			oninput={syncListsFromText}
			onchange={syncListsFromText}
			onblur={syncListsFromText}
			rows="3"
			placeholder="987654321098765432"
			spellcheck="false"
		></textarea>
	</SettingsField>
	<SettingsToggle
		label="Require @mention in server channels"
		bind:checked={cometmind.gateway.discord.requireMention}
	/>
</SettingsSection>

<style>
	.gateway-runtime {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
	}

	.gateway-status {
		margin: 0;
		font-size: 11px;
		font-weight: 600;
		color: var(--text-muted);
	}

	.gateway-status.running {
		color: var(--color-2f6f4f);
	}

	textarea {
		resize: vertical;
		min-height: 72px;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 12px;
	}

	.path-row {
		display: flex;
		gap: var(--space-8);
		align-items: center;
	}

	.path-row input {
		flex: 1;
		min-width: 0;
	}
</style>
