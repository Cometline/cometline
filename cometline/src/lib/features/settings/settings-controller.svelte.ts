import { settingsStore } from '#lib/stores/settings.svelte.js';
import type { AppSettings, ProviderSettings, ShortcutAction, ShortcutBinding } from '#lib/types.js';
import { normalizeModelRoleDraft } from './model-role-draft';
import { pendingSections, type SettingsSection } from './pending-settings';
import {
	applyMemorySettingsToDraft,
	cloneSettings,
	providerPayloadFromDraft
} from './settings-draft';
import { saveStatusMessage } from './settings-save';
import type { CometMindPanelRef, MemoryPanelRef } from './settings-panel-types';

export type { SettingsSection };

export type PanelPreference =
	| 'confirmCloseOnCmdW'
	| 'confirmBeforeDeletingChats'
	| 'confirmBeforeDeletingMedia'
	| 'fileSearchSource';

const toggleMessages = (on: string, off: string, failed: string) => ({
	saved: (value: boolean) => (value ? on : off),
	failed
});

const PREFERENCE_MESSAGES: {
	[K in PanelPreference]: { saved: (value: AppSettings[K]) => string; failed: string };
} = {
	confirmCloseOnCmdW: toggleMessages(
		'Will ask for confirmation before closing with ⌘W.',
		'Closing with ⌘W will hide without confirmation.',
		'Failed to save close preference'
	),
	confirmBeforeDeletingChats: toggleMessages(
		'Will ask for confirmation before deleting chats.',
		'Chats will delete without confirmation.',
		'Failed to save delete confirmation preference'
	),
	confirmBeforeDeletingMedia: toggleMessages(
		'Will ask for confirmation before deleting Gallery media.',
		'Gallery media will delete without confirmation.',
		'Failed to save media delete preference'
	),
	fileSearchSource: {
		saved: (source) =>
			source === 'wiki'
				? 'File search defaults to wiki.'
				: 'File search defaults to workspace.',
		failed: 'Failed to save file search preference'
	}
};

function freshDraft(settings: ProviderSettings): ProviderSettings {
	return normalizeModelRoleDraft(cloneSettings(settings));
}

/** Owns one open settings panel: its draft, dirty state, instant edits, and saving. */
export function createSettingsController(
	panels: {
		getCometmindPanel?: () => CometMindPanelRef | undefined;
		getMemoryPanel?: () => MemoryPanelRef | undefined;
	} = {}
) {
	// Saves send only what changed since `base`, so edits made elsewhere survive.
	let base = $state.raw<ProviderSettings>(cloneSettings(settingsStore.settings));
	let draft = $state<ProviderSettings>(freshDraft(settingsStore.settings));
	let activeSection = $state<SettingsSection>('models');
	let status = $state('');
	let selectedProviderId = $state(settingsStore.settings.providers[0]?.id || '');
	let modelSearch = $state('');
	let cometmindPanelKey = $state(0);
	let memoryPanelKey = $state(0);
	let screenCaptureStatus = $state('unknown');

	const selectedProvider = $derived(
		draft.providers.find((provider) => provider.id === selectedProviderId) ?? draft.providers[0]
	);

	// Everything read here must be pure; see docs/SETTINGS_AND_PERSISTENCE.md.
	const dirtySections = $derived(pendingSections(draft, base));
	const memoryPanelDirty = $derived(panels.getMemoryPanel?.()?.isDirty?.() ?? false);
	const hasPendingChanges = $derived(dirtySections.size > 0 || memoryPanelDirty);
	const saveDisabled = $derived(
		settingsStore.isSaving ||
			settingsStore.isFetchingModels ||
			!hasPendingChanges ||
			(activeSection === 'memory' && (panels.getMemoryPanel?.()?.isBusy?.() ?? false))
	);

	function navSectionDirty(section: SettingsSection): boolean {
		return dirtySections.has(section) || (section === 'memory' && memoryPanelDirty);
	}

	function selectSection(section: SettingsSection) {
		activeSection = section;
		status = '';
	}

	function setDraft(next: ProviderSettings) {
		draft = normalizeModelRoleDraft(next);
	}

	function resetDraft(settings: ProviderSettings) {
		base = cloneSettings(settings);
		setDraft(cloneSettings(settings));
		cometmindPanelKey += 1;
		if (!settings.providers.some((provider) => provider.id === selectedProviderId)) {
			selectedProviderId = settings.providers[0]?.id ?? '';
		}
	}

	async function saveMemorySection() {
		try {
			const memoryPayload = panels.getMemoryPanel?.()?.buildSavePayload?.();
			if (!memoryPayload) throw new Error('Memory settings are not available');
			const next = applyMemorySettingsToDraft(draft, memoryPayload);
			setDraft(next);
			const { settings, memory, action, reload } = await settingsStore.save(
				providerPayloadFromDraft(next),
				{ memory: memoryPayload, base }
			);
			if (memory) panels.getMemoryPanel?.()?.applySavedMemory?.(memory);
			base = cloneSettings(settings);
			setDraft(cloneSettings(settings));
			status = saveStatusMessage('memory', action, reload);
		} catch (error) {
			status = error instanceof Error ? error.message : 'Failed to save memory settings';
		}
	}

	async function save() {
		status = '';
		panels.getCometmindPanel?.()?.syncFields?.();
		const section = activeSection;
		if (section === 'memory') return saveMemorySection();

		const preservedSearch = modelSearch;
		const { settings, action, reload } = await settingsStore.save(
			providerPayloadFromDraft(draft),
			{ base }
		);
		resetDraft(settings);
		activeSection = section;
		modelSearch = preservedSearch;
		status = saveStatusMessage(section, action, reload);
	}

	async function persistDraftForRuntime(
		overrides: Partial<Pick<ProviderSettings['cometmind'], 'mcp'>> = {}
	) {
		panels.getCometmindPanel?.()?.syncFields?.();
		const payload = providerPayloadFromDraft(draft);
		payload.cometmind = { ...payload.cometmind, ...overrides };
		const { settings, reload } = await settingsStore.save(payload, { base });
		base = cloneSettings(settings);
		setDraft(cloneSettings(settings));
		if (reload?.action === 'restart-fallback') {
			throw new Error(
				`Settings saved, but CometMind had to restart instead of reloading in place: ${reload.error ?? 'unknown error'}`
			);
		}
	}

	function discard() {
		resetDraft(settingsStore.settings);
		modelSearch = '';
		memoryPanelKey += 1;
		status = 'Discarded unsaved changes.';
	}

	/** Follows settings changed elsewhere while this draft has no edits of its own. */
	function followExternal(settings: ProviderSettings) {
		if (settingsStore.isSaving || hasPendingChanges) return;
		if (pendingSections(settings, base).size === 0) return;
		resetDraft(settings);
		memoryPanelKey += 1;
	}

	function loadDesktopPreferences() {
		const api = window.electronAPI;
		void api?.getOpenAtLogin?.().then((current) => {
			if (current) draft.app.openAtLogin = current.openAtLogin;
		});
		void api?.getScreenCaptureAccess?.().then((current) => {
			if (!current) return;
			screenCaptureStatus = current.status ?? 'unknown';
			draft.app.screenCapturePreferred = Boolean(current.preferred);
		});
	}

	async function updateShortcut(action: ShortcutAction, binding: ShortcutBinding) {
		const shortcuts = { ...draft.shortcuts, [action]: binding };
		draft.shortcuts = shortcuts;
		await settingsStore.savePreferences({ shortcuts });
		status = 'Shortcut updated and saved.';
	}

	async function setPreference<K extends PanelPreference>(key: K, value: AppSettings[K]) {
		const messages = PREFERENCE_MESSAGES[key];
		draft.app[key] = value;
		try {
			await settingsStore.savePreferences({ [key]: value });
			status = messages.saved(value);
		} catch (error) {
			draft.app[key] = settingsStore.settings.app[key];
			status = error instanceof Error ? error.message : messages.failed;
		}
	}

	async function setOpenAtLogin(enabled: boolean) {
		draft.app.openAtLogin = enabled;
		const result = await window.electronAPI?.setOpenAtLogin?.(enabled);
		if (!result) return;

		draft.app.openAtLogin = result.openAtLogin;
		if (result.openedSettings) {
			const devNote = result.isDev ? ' In dev mode it may appear as Electron.' : '';
			status = result.needsApproval
				? `macOS needs your approval in System Settings → Login Items. Enable Cometline there.${devNote}`
				: `Opened System Settings → Login Items. Confirm Cometline is allowed to open at login.${devNote}`;
		} else if (!enabled) {
			status = 'Cometline will no longer open at login.';
		} else if (result.openAtLogin) {
			status = 'Cometline will open at login.';
		}
	}

	async function setScreenCapturePreferred(enabled: boolean) {
		draft.app.screenCapturePreferred = enabled;
		const result = await window.electronAPI?.setScreenCapturePreferred?.(enabled);
		if (!result) return;

		screenCaptureStatus = result.status ?? 'unknown';
		draft.app.screenCapturePreferred = Boolean(result.preferred);
		if (result.openedSettings) {
			status =
				result.message ??
				'Opened System Settings → Screen & System Audio Recording. Enable Cometline there.';
		} else if (!enabled) {
			status = 'Screen capture preference turned off.';
		} else if (result.status === 'granted') {
			status = 'Screen capture is allowed.';
		} else if (result.message) {
			status = result.message;
		}
	}

	async function openScreenCaptureSettings() {
		const opened = await window.electronAPI?.openScreenCaptureSettings?.();
		if (opened) status = 'Opened System Settings → Screen & System Audio Recording.';
		const current = await window.electronAPI?.getScreenCaptureAccess?.();
		if (current) screenCaptureStatus = current.status ?? screenCaptureStatus;
	}

	return {
		get draft() {
			return draft;
		},
		set draft(next: ProviderSettings) {
			setDraft(next);
		},
		get activeSection() {
			return activeSection;
		},
		get status() {
			return status;
		},
		set status(message: string) {
			status = message;
		},
		get selectedProviderId() {
			return selectedProviderId;
		},
		set selectedProviderId(id: string) {
			selectedProviderId = id;
		},
		get selectedProvider(): ProviderSettings['providers'][number] | undefined {
			return selectedProvider;
		},
		get modelSearch() {
			return modelSearch;
		},
		set modelSearch(search: string) {
			modelSearch = search;
		},
		get cometmindPanelKey() {
			return cometmindPanelKey;
		},
		get memoryPanelKey() {
			return memoryPanelKey;
		},
		get screenCaptureStatus() {
			return screenCaptureStatus;
		},
		get hasPendingChanges() {
			return hasPendingChanges;
		},
		get saveDisabled() {
			return saveDisabled;
		},
		navSectionDirty,
		selectSection,
		save,
		discard,
		persistDraftForRuntime,
		followExternal,
		loadDesktopPreferences,
		updateShortcut,
		setPreference,
		setOpenAtLogin,
		setScreenCapturePreferred,
		openScreenCaptureSettings
	};
}

export type SettingsController = ReturnType<typeof createSettingsController>;
