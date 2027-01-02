<script lang="ts">
	import SettingsButton from '#lib/features/settings/components/SettingsButton.svelte';
	import { Archive, RotateCcw, Trash2, RefreshCw } from '@lucide/svelte';
	import type { JobResource } from '#lib/client/cometmind.js';

	let {
		job,
		saving = false,
		isArchived,
		isBlocked,
		onDelete,
		onArchive,
		onUnarchive,
		onRetry
	}: {
		job: JobResource;
		saving?: boolean;
		isArchived: boolean;
		isBlocked: boolean;
		onDelete?: (job: JobResource) => void | Promise<void>;
		onArchive?: (job: JobResource) => void | Promise<void>;
		onUnarchive?: (job: JobResource) => void | Promise<void>;
		onRetry?: (job: JobResource) => void | Promise<void>;
	} = $props();
</script>

<footer class="drawer-footer">
	{#if isBlocked && !isArchived}
		<SettingsButton variant="primary" disabled={saving} onclick={() => void onRetry?.(job)}>
			<RefreshCw size={14} />
			Retry now
		</SettingsButton>
	{/if}
	{#if job.status === 'done' && !isArchived}
		<SettingsButton disabled={saving} onclick={() => void onArchive?.(job)}>
			<Archive size={14} />
			Archive
		</SettingsButton>
	{/if}
	{#if isArchived}
		<SettingsButton disabled={saving} onclick={() => void onUnarchive?.(job)}>
			<RotateCcw size={14} />
			Unarchive
		</SettingsButton>
	{/if}
	{#if !isArchived}
		<SettingsButton variant="danger" disabled={saving} onclick={() => void onDelete?.(job)}>
			<Trash2 size={14} />
			Delete
		</SettingsButton>
	{/if}
</footer>

<style>
	.drawer-footer {
		display: flex;
		gap: var(--space-8);
		padding: var(--space-12) var(--space-16) var(--space-16);
		border-top: 1px solid var(--border-soft);
		background: var(--panel-bg);
	}
</style>
