<script lang="ts">
	import SettingsButton from '../SettingsButton.svelte';
	import ClientTokenField from '../ClientTokenField.svelte';
	import {
		Download,
		FolderOpen,
		LoaderCircle,
		RefreshCw,
		Sparkles,
		Trash2
	} from '@lucide/svelte';
	import { shellStore } from '#lib/stores/shell.svelte.js';
	import type { createSettingsPanelApp } from '../../settings-panel-app.svelte';

	let { controller }: { controller: ReturnType<typeof createSettingsPanelApp> } = $props();
</script>

<section class="settings-panel-frame">
	<div class="settings-panel-body">
		<ClientTokenField />

		<div class="settings-row align-start">
			<div class="settings-row-copy">
				<span class="settings-row-label">Workspace</span>
				<span
					class="settings-row-value workspace-path"
					title={shellStore.defaultWorkspacePath}
				>
					{shellStore.defaultWorkspacePath}
				</span>
			</div>
			<div class="settings-row-actions">
				<SettingsButton onclick={controller.changeWorkspace}>
					<FolderOpen size={14} />
					Change
				</SettingsButton>
			</div>
		</div>

		<div class="settings-row align-start">
			<div class="settings-row-copy">
				<span class="settings-row-label">Workspace cleanup</span>
				<span class="settings-row-hint">
					Remove deleted workspace folders from /change and CometMind registrations.
				</span>
				{#if controller.workspacePruneMessage}
					<span class="workspace-prune-message">{controller.workspacePruneMessage}</span>
				{/if}
			</div>
			<div class="settings-row-actions">
				<SettingsButton
					onclick={controller.cleanupWorkspaces}
					disabled={controller.workspacePruning}
				>
					{#if controller.workspacePruning}
						<span class="spin small"><LoaderCircle size={14} /></span>
					{:else}
						<Trash2 size={14} />
					{/if}
					Clean up
				</SettingsButton>
			</div>
		</div>

		<div class="settings-row align-start">
			<div class="settings-row-copy">
				<span class="settings-row-label">Updates</span>
				<span
					class="update-status"
					class:update-error={controller.updateState.status === 'error'}
					class:update-ready={controller.updateState.status === 'ready'}
				>
					{#if controller.checkingUpdates || controller.updateState.status === 'checking' || controller.updateState.status === 'downloading'}
						<span class="spin small"><LoaderCircle size={14} /></span>
					{/if}
					{controller.updateStatusText}
				</span>
			</div>
			<div class="settings-row-actions">
				{#if controller.updateState.status === 'ready'}
					<SettingsButton
						variant="primary"
						onclick={controller.installUpdate}
						disabled={controller.installingUpdate}
					>
						{#if controller.installingUpdate}<span class="spin"
								><LoaderCircle size={14} /></span
							>{:else}<Download size={14} />{/if}
						Install update
					</SettingsButton>
				{:else}
					<SettingsButton
						onclick={controller.checkForUpdates}
						disabled={!controller.canCheckUpdates}
					>
						{#if controller.checkingUpdates || controller.updateState.status === 'checking'}<span
								class="spin"><LoaderCircle size={14} /></span
							>{:else}<RefreshCw size={14} />{/if}
						Check for updates
					</SettingsButton>
				{/if}
			</div>
		</div>

		<div class="settings-row">
			<div class="settings-row-copy">
				<span class="settings-row-label">Intro</span>
				<span class="settings-row-hint">Replay the first-run animation</span>
			</div>
			<div class="settings-row-actions">
				<SettingsButton onclick={controller.replayIntro}>
					<Sparkles size={14} />
					Replay intro
				</SettingsButton>
			</div>
		</div>
		<div class="settings-row">
			<div class="settings-row-copy">
				<span class="settings-row-label">Setup wizard</span>
				<span class="settings-row-hint">Guided persona, provider, and model setup</span>
			</div>
			<div class="settings-row-actions">
				<SettingsButton onclick={controller.runSetupWizard}>
					<Sparkles size={14} />
					Run setup wizard
				</SettingsButton>
			</div>
		</div>
		<div class="settings-row">
			<span class="settings-row-label">Version</span>
			<span class="settings-row-value mr-2">{controller.appVersion || '—'}</span>
		</div>
	</div>
</section>

<style>
	.update-status {
		display: inline-flex;
		align-items: center;
		gap: var(--space-6);
		font-size: 13px;
		font-weight: 650;
		color: var(--text-main);
	}

	.update-status.update-error {
		color: var(--status-error);
	}

	.update-status.update-ready {
		color: var(--color-027a48);
	}

	.workspace-path {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		max-width: 420px;
	}

	.workspace-prune-message {
		font-size: 12px;
		line-height: 1.45;
		color: var(--text-muted);
		max-width: 420px;
	}
</style>
