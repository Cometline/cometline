<script lang="ts">
	import SettingsField from './SettingsField.svelte';
	import SettingsSection from './SettingsSection.svelte';
	import SettingsButton from './SettingsButton.svelte';
	import SettingsToggle from './SettingsToggle.svelte';
	import StorageRetentionSection from './general/StorageRetentionSection.svelte';
	import DataBackupSection from './general/DataBackupSection.svelte';
	import type {
		CometMindStorageSettings,
		FileSearchSource
	} from '#lib/features/settings/schema.js';
	import {
		miniWindowTimeoutFromInput,
		screenCaptureStatusLabel
	} from '#lib/features/settings/general-panel-inputs.js';
	import { currentRuntimePlatform } from '#lib/platform.js';

	let {
		openAtLogin = $bindable(false),
		screenCapturePreferred = $bindable(false),
		screenCaptureStatus = $bindable('unknown'),
		confirmCloseOnCmdW = $bindable(true),
		confirmBeforeDeletingChats = $bindable(true),
		confirmBeforeDeletingMedia = $bindable(true),
		fileSearchSource = $bindable<FileSearchSource>('wiki'),
		miniWindowInactivityTimeoutMinutes = $bindable(30),
		storage = $bindable<CometMindStorageSettings>(),
		onOpenAtLoginChange,
		onScreenCapturePreferredChange,
		onOpenScreenCaptureSettings,
		onConfirmCloseOnCmdWChange,
		onConfirmBeforeDeletingChatsChange,
		onConfirmBeforeDeletingMediaChange,
		onFileSearchSourceChange
	}: {
		openAtLogin: boolean;
		screenCapturePreferred: boolean;
		screenCaptureStatus: string;
		confirmCloseOnCmdW: boolean;
		confirmBeforeDeletingChats: boolean;
		confirmBeforeDeletingMedia: boolean;
		fileSearchSource: FileSearchSource;
		miniWindowInactivityTimeoutMinutes: number;
		storage: CometMindStorageSettings;
		onOpenAtLoginChange?: (enabled: boolean) => void | Promise<void>;
		onScreenCapturePreferredChange?: (enabled: boolean) => void | Promise<void>;
		onOpenScreenCaptureSettings?: () => void | Promise<void>;
		onConfirmCloseOnCmdWChange?: (enabled: boolean) => void | Promise<void>;
		onConfirmBeforeDeletingChatsChange?: (enabled: boolean) => void | Promise<void>;
		onConfirmBeforeDeletingMediaChange?: (enabled: boolean) => void | Promise<void>;
		onFileSearchSourceChange?: (source: FileSearchSource) => void | Promise<void>;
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
				bind:checked={confirmBeforeDeletingChats}
				onchange={onConfirmBeforeDeletingChatsChange}
			/>
			<SettingsToggle
				label="Confirm before deleting Gallery media"
				description="Ask for confirmation before permanently deleting an image or video from Gallery."
				bind:checked={confirmBeforeDeletingMedia}
				onchange={onConfirmBeforeDeletingMediaChange}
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
				bind:checked={confirmCloseOnCmdW}
				onchange={onConfirmCloseOnCmdWChange}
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
					selected={fileSearchSource === 'wiki'}
					onclick={() => {
						fileSearchSource = 'wiki';
						void onFileSearchSourceChange?.('wiki');
					}}
				>
					Wiki
				</SettingsButton>
				<SettingsButton
					variant="segment"
					selected={fileSearchSource === 'workspace'}
					onclick={() => {
						fileSearchSource = 'workspace';
						void onFileSearchSourceChange?.('workspace');
					}}
				>
					Workspace
				</SettingsButton>
				<SettingsButton
					variant="segment"
					selected={fileSearchSource === 'content'}
					onclick={() => {
						fileSearchSource = 'content';
						void onFileSearchSourceChange?.('content');
					}}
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
