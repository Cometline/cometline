<script lang="ts">
	import SettingsField from './SettingsField.svelte';
	import SettingsSection from './SettingsSection.svelte';
	import SettingsButton from './SettingsButton.svelte';
	import SettingsToggle from './SettingsToggle.svelte';
	import StorageRetentionSection from './general/StorageRetentionSection.svelte';
	import DataBackupSection from './general/DataBackupSection.svelte';
	import type { CometMindStorageSettings } from '#lib/features/settings/schema.js';
	import type { AppSettings } from '#lib/types.js';
	import {
		miniWindowTimeoutFromInput,
		screenCaptureStatusLabel
	} from '#lib/features/settings/general-panel-inputs.js';
	import type { PanelPreference } from '#lib/features/settings/settings-controller.svelte.js';
	import { currentRuntimePlatform } from '#lib/platform.js';

	let {
		openAtLogin = $bindable(false),
		screenCapturePreferred = $bindable(false),
		screenCaptureStatus = $bindable('unknown'),
		preferences,
		miniWindowInactivityTimeoutMinutes = $bindable(30),
		storage = $bindable<CometMindStorageSettings>(),
		onOpenAtLoginChange,
		onScreenCapturePreferredChange,
		onOpenScreenCaptureSettings,
		onPreferenceChange
	}: {
		openAtLogin: boolean;
		screenCapturePreferred: boolean;
		screenCaptureStatus: string;
		preferences: Pick<AppSettings, PanelPreference>;
		miniWindowInactivityTimeoutMinutes: number;
		storage: CometMindStorageSettings;
		onOpenAtLoginChange?: (enabled: boolean) => void | Promise<void>;
		onScreenCapturePreferredChange?: (enabled: boolean) => void | Promise<void>;
		onOpenScreenCaptureSettings?: () => void | Promise<void>;
		onPreferenceChange: <K extends PanelPreference>(
			key: K,
			value: AppSettings[K]
		) => void | Promise<void>;
	} = $props();

	const screenStatusLabel = $derived(screenCaptureStatusLabel(screenCaptureStatus));
	// Login items and System Settings deep links are macOS-only; Linux/Windows
	// builds hide those controls. The close-window confirmation applies everywhere
	// (⌘W on macOS, Ctrl+W elsewhere), but only macOS hides instead of quitting.
	const isMac = currentRuntimePlatform() === 'mac';
	const commandKeyLabel = isMac ? '⌘' : 'Ctrl+';

	function onMiniWindowTimeoutInput(event: Event) {
		miniWindowInactivityTimeoutMinutes = miniWindowTimeoutFromInput(event);
	}
</script>

<section class="general-panel settings-panel-frame">
	<div class="settings-panel-body">
		<SettingsSection inline title="Startup">
			{#snippet description()}{isMac
					? 'Control how Cometline launches on your Mac.'
					: 'Control how Cometline behaves.'}{/snippet}

			{#if isMac}
				<SettingsToggle
					label="Open at login"
					description="Launch Cometline when you sign in. On macOS 13+, you may need to approve it in System Settings → Login Items."
					bind:checked={openAtLogin}
					disabled={!window.electronAPI?.setOpenAtLogin}
					onchange={onOpenAtLoginChange}
				/>
			{/if}
			<SettingsToggle
				label="Confirm before deleting chats"
				description="Ask for confirmation before permanently deleting a chat."
				checked={preferences.confirmBeforeDeletingChats}
				onchange={(enabled) => onPreferenceChange('confirmBeforeDeletingChats', enabled)}
			/>
			<SettingsToggle
				label="Confirm before deleting Gallery media"
				description="Ask for confirmation before permanently deleting an image or video from Gallery."
				checked={preferences.confirmBeforeDeletingMedia}
				onchange={(enabled) => onPreferenceChange('confirmBeforeDeletingMedia', enabled)}
			/>
		</SettingsSection>

		<SettingsSection inline title="Screen & system audio">
			{#snippet description()}Allow Cometline to capture the screen so the agent can take
				screenshots and show them inline in chat. You can change this later{isMac
					? '; macOS may still ask for approval in System Settings.'
					: '.'}{/snippet}

			<SettingsToggle
				label="Enable screen capture"
				description="Prefers Screen & System Audio Recording so screenshots can appear inline in chat."
				bind:checked={screenCapturePreferred}
				disabled={!window.electronAPI?.setScreenCapturePreferred}
				onchange={onScreenCapturePreferredChange}
			/>
			<p class="permission-status">{screenStatusLabel}</p>
			{#if isMac && window.electronAPI?.openScreenCaptureSettings}
				<SettingsButton
					class="permission-action"
					onclick={() => void onOpenScreenCaptureSettings?.()}
				>
					Open System Settings…
				</SettingsButton>
			{/if}
		</SettingsSection>

		<SettingsSection
			inline
			title="Window"
			description="Control what happens when you close the main window with {commandKeyLabel}W."
		>
			<SettingsToggle
				label="Confirm before closing"
				description={isMac
					? 'Ask for confirmation when closing the main window with ⌘W. The window hides to the menu bar instead of quitting.'
					: 'Ask for confirmation when closing the main window with Ctrl+W. The window hides to the tray when your desktop has one; otherwise Cometline quits.'}
				checked={preferences.confirmCloseOnCmdW}
				onchange={(enabled) => onPreferenceChange('confirmCloseOnCmdW', enabled)}
			/>
		</SettingsSection>

		<SettingsSection
			inline
			title="File search"
			description="Default source for the {commandKeyLabel}P quick-open file search modal."
		>
			<div class="source-toggle segment-group" role="group" aria-label="File search source">
				<SettingsButton
					variant="segment"
					selected={preferences.fileSearchSource === 'wiki'}
					onclick={() => void onPreferenceChange('fileSearchSource', 'wiki')}
				>
					Wiki
				</SettingsButton>
				<SettingsButton
					variant="segment"
					selected={preferences.fileSearchSource === 'workspace'}
					onclick={() => void onPreferenceChange('fileSearchSource', 'workspace')}
				>
					Workspace
				</SettingsButton>
				<SettingsButton
					variant="segment"
					selected={preferences.fileSearchSource === 'content'}
					onclick={() => void onPreferenceChange('fileSearchSource', 'content')}
				>
					Content
				</SettingsButton>
			</div>
		</SettingsSection>

		<SettingsSection
			inline
			title="Mini window"
			description="Control when the compact window starts a fresh rolling session."
		>
			<SettingsField label="Mini window reset timeout (minutes)" compact>
				<input
					type="number"
					min="1"
					max="1440"
					step="1"
					value={miniWindowInactivityTimeoutMinutes}
					oninput={onMiniWindowTimeoutInput}
				/>
				<small>
					After the mini window stays hidden long enough, the next hotkey open starts a
					new rolling session. Current setting: {miniWindowInactivityTimeoutMinutes} minute{miniWindowInactivityTimeoutMinutes ===
					1
						? ''
						: 's'}.
				</small>
			</SettingsField>
		</SettingsSection>

		<StorageRetentionSection bind:storage />

		<DataBackupSection bind:storage />
	</div>
</section>

<style>
	.permission-status {
		margin: 0;
		font-size: 12px;
		line-height: 1.45;
		color: var(--text-muted);
	}
</style>
