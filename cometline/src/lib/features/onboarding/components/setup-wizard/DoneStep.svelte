<script lang="ts">
	import { FolderOpen } from '@lucide/svelte';
	import { shortcutTooltipKbd } from '#lib/components/shortcut-tooltip.js';
	import SettingsButton from '#lib/features/settings/components/SettingsButton.svelte';
	import SettingsSection from '#lib/features/settings/components/SettingsSection.svelte';
	import SettingsToggle from '#lib/features/settings/components/SettingsToggle.svelte';
	import { screenCaptureStatusLabel } from '#lib/features/settings/general-panel-inputs.js';
	import type { ShortcutAction } from '#lib/keyboard-shortcuts.js';
	import { currentRuntimePlatform } from '#lib/platform.js';
	import { settingsStore } from '#lib/stores/settings.svelte.js';
	import { shellStore } from '#lib/stores/shell.svelte.js';
	import type { SetupWizardController } from '#lib/features/onboarding/setup-wizard-controller.svelte.js';
	import { compactShortcut } from '#lib/features/onboarding/setup-wizard.js';
	import StepIntro from './StepIntro.svelte';

	let { wizard }: { wizard: SetupWizardController } = $props();

	const api = window.electronAPI;
	const isMac = currentRuntimePlatform() === 'mac';
	const teammate = $derived(
		wizard.personas.team.find(({ persona }) => persona.id !== wizard.personas.lead.id)?.persona
	);
	const shortcuts = $derived.by(() => {
		const wanted: [ShortcutAction, string][] = [
			['newChat', 'New chat'],
			...(teammate ? [['nextSpace', 'Next persona'] as [ShortcutAction, string]] : []),
			['toggleMiniWindow', 'Mini window'],
			['openFileSearch', 'Search files'],
			['openSettings', 'Settings']
		];
		return wanted.flatMap(([action, label]) => {
			const keys = shortcutTooltipKbd(action, settingsStore.settings.shortcuts);
			return keys ? [{ label, keys: compactShortcut(keys) }] : [];
		});
	});
</script>

<StepIntro>Your settings are saved. These extras are optional and apply right away.</StepIntro>
{#if wizard.saveError}
	<p class="settings-field-hint error" role="alert">{wizard.saveError}</p>
{/if}

<section class="settings-panel-frame">
	{#if api?.selectWorkspacePath}
		<SettingsSection
			title="Workspace folder"
			description="Where new chats read and edit files."
		>
			{#snippet actions()}
				<SettingsButton onclick={wizard.changeWorkspace}>
					<FolderOpen size={14} /> Change
				</SettingsButton>
			{/snippet}
			<span class="settings-row-value path">{shellStore.defaultWorkspacePath}</span>
		</SettingsSection>
	{/if}
	<SettingsSection title="Preferences">
		<SettingsToggle
			label="Enable screen capture"
			description="Let personas take screenshots and show them in chat. {screenCaptureStatusLabel(
				wizard.screenCaptureStatus
			)}."
			bind:checked={() => wizard.screenCapturePreferred, wizard.setWizardScreenCapture}
			disabled={wizard.screenCaptureBusy || !api?.setScreenCapturePreferred}
		/>
		{#if isMac && wizard.screenCapturePreferred && wizard.screenCaptureStatus !== 'granted' && api?.openScreenCaptureSettings}
			<SettingsButton
				class="permission-action"
				onclick={() => void api.openScreenCaptureSettings()}
			>
				Open System Settings…
			</SettingsButton>
		{/if}
		{#if isMac && api?.setOpenAtLogin}
			<SettingsToggle
				label="Open at login"
				description={wizard.preferenceNote ||
					'Launch Cometline when you sign in to your Mac.'}
				bind:checked={() => wizard.openAtLogin, wizard.setOpenAtLogin}
			/>
		{/if}
	</SettingsSection>
</section>

<section class="settings-panel-frame">
	<SettingsSection title="Good to know">
		<dl>
			{#if teammate}
				<div>
					<dt>Mention a teammate</dt>
					<dd><kbd>#{teammate.name}</kbd></dd>
				</div>
			{/if}
			<div>
				<dt>Mention a file</dt>
				<dd><kbd>@</kbd></dd>
			</div>
			{#each shortcuts as { label, keys } (label)}
				<div>
					<dt>{label}</dt>
					<dd><kbd>{keys}</kbd></dd>
				</div>
			{/each}
		</dl>
		<p class="settings-field-hint">
			Connect outside tools in Settings → Connector, and give each persona a Discord bot in
			Settings → Personas.
		</p>
	</SettingsSection>
</section>

<style>
	.path {
		overflow-wrap: anywhere;
	}

	dl {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
		gap: var(--space-8) var(--space-24);
		margin: 0;
	}

	dl div {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-8);
		font-size: 12px;
		color: var(--text-muted);
	}

	dd {
		margin: 0;
	}

	kbd {
		padding: var(--space-2) var(--space-7);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-6);
		background: var(--panel-bg);
		font-family: inherit;
		font-size: 11px;
		color: var(--text-main);
		white-space: nowrap;
	}
</style>
