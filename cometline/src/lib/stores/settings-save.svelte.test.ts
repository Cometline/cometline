// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemorySettings } from '#lib/client/cometmind.js';
import type { SettingsPatch } from '#lib/features/settings/settings-apply.js';
import type { ProviderSettings } from '#lib/types.js';

const mocks = vi.hoisted(() => ({
	putMemorySettings: vi.fn(),
	retention: vi.fn(),
	connection: { status: 'idle', reconnect: vi.fn() }
}));

vi.mock('#lib/client/cometmind.js', () => ({
	lookupModelCatalog: vi.fn(async () => []),
	putMemorySettings: mocks.putMemorySettings
}));
vi.mock('#lib/retention/storage-retention-sync.js', () => ({
	runStorageRetentionAndSyncSessions: mocks.retention
}));
vi.mock('./runtime.svelte', () => ({ connectionState: mocks.connection }));

import { settingsStore } from './settings.svelte';
import { defaultSettings, normalizeSettings } from '#lib/features/settings/schema.js';

const saveProviderSettings = vi.fn();

function draft(edit: (settings: ProviderSettings) => void = () => {}) {
	const next = normalizeSettings(settingsStore.settings);
	edit(next);
	return next;
}

function useElectron() {
	saveProviderSettings.mockImplementation(async (patch: SettingsPatch) => ({
		settings: draft((s) => Object.assign(s, patch, { app: { ...s.app, ...patch.app } })),
		action: 'none',
		reload: null
	}));
	Object.assign(window, { electronAPI: { saveProviderSettings } });
}

function stored(): ProviderSettings {
	return JSON.parse(localStorage.getItem('cometline-settings')!);
}

beforeEach(() => {
	vi.clearAllMocks();
	localStorage.clear();
	mocks.connection.status = 'idle';
	settingsStore.apply(defaultSettings());
});

afterEach(() => {
	Reflect.deleteProperty(window, 'electronAPI');
});

describe('settingsStore.save', () => {
	it('sends only the document to Electron and returns the action it took', async () => {
		useElectron();
		const next = draft((s) => (s.cometmind.mcp.enabled = true));
		const reload = { action: 'reload', healthy: true };
		saveProviderSettings.mockResolvedValueOnce({ settings: next, action: 'reload', reload });

		const pending = settingsStore.save(next);
		expect(settingsStore.isSaving).toBe(true);

		expect(await pending).toEqual({ settings: next, action: 'reload', reload });
		expect(saveProviderSettings).toHaveBeenCalledWith(next, undefined);
		expect(settingsStore.settings.cometmind.mcp.enabled).toBe(true);
		expect(settingsStore.isSaving).toBe(false);
		expect(mocks.connection.reconnect).not.toHaveBeenCalled();
	});

	it('forwards an exception and reconnects after a restart', async () => {
		useElectron();
		const next = draft();
		saveProviderSettings.mockResolvedValueOnce({
			settings: next,
			action: 'restart',
			reload: { action: 'restart', healthy: true }
		});
		await settingsStore.save(next, { exception: 'setup-wizard' });
		expect(saveProviderSettings).toHaveBeenCalledWith(next, 'setup-wizard');
		expect(mocks.connection.reconnect).toHaveBeenCalledOnce();
	});

	it('saves memory settings and runs retention when the runtime is ready', async () => {
		useElectron();
		mocks.connection.status = 'ready';
		const memory = { enabled: true } as MemorySettings;
		mocks.putMemorySettings.mockResolvedValueOnce({ enabled: false });
		const result = await settingsStore.save(draft(), { memory });
		expect(mocks.putMemorySettings).toHaveBeenCalledWith(memory);
		expect(result.memory).toEqual({ enabled: false });
		expect(mocks.retention).toHaveBeenCalledOnce();
	});

	it('records a failed write and keeps the previous settings', async () => {
		useElectron();
		saveProviderSettings.mockRejectedValueOnce(new Error('disk full'));
		await expect(
			settingsStore.save(draft((s) => (s.cometmind.mcp.enabled = true)))
		).rejects.toThrow('disk full');
		expect(settingsStore.error).toBe('disk full');
		expect(settingsStore.isSaving).toBe(false);
		expect(settingsStore.settings.cometmind.mcp.enabled).toBe(false);
	});

	it('classifies and stores in localStorage without Electron', async () => {
		const reloaded = await settingsStore.save(draft((s) => (s.cometmind.mcp.enabled = true)));
		expect(reloaded.action).toBe('reload');
		expect(reloaded.reload).toBeUndefined();
		expect(stored().cometmind.mcp.enabled).toBe(true);

		const restarted = await settingsStore.save(draft((s) => (s.cometmind.logLevel = 'debug')));
		expect(restarted.action).toBe('restart');
		expect(mocks.connection.reconnect).toHaveBeenCalledOnce();

		settingsStore.apply(defaultSettings());
		await settingsStore.load();
		expect(settingsStore.settings.cometmind.logLevel).toBe('debug');
	});
});

describe('settingsStore.savePreferences', () => {
	it('applies at once and skips the full-save follow-up', async () => {
		useElectron();
		mocks.connection.status = 'ready';
		const pending = settingsStore.savePreferences({ confirmBeforeDeletingMedia: false });
		expect(settingsStore.settings.app.confirmBeforeDeletingMedia).toBe(false);
		expect(settingsStore.isSaving).toBe(false);
		await pending;
		expect(saveProviderSettings).toHaveBeenCalledWith(
			{ app: { confirmBeforeDeletingMedia: false } },
			undefined
		);
		expect(mocks.retention).not.toHaveBeenCalled();
	});

	it('installs the document Electron returns', async () => {
		useElectron();
		const reply = draft((s) => {
			s.app.hasSeenIntro = true;
			s.app.miniWindowSessionId = 'from-disk';
		});
		saveProviderSettings.mockResolvedValueOnce({ settings: reply, action: 'none' });
		await settingsStore.savePreferences({ hasSeenIntro: true });
		expect(settingsStore.settings.app.miniWindowSessionId).toBe('from-disk');
	});

	it('normalizes values and skips writes that change nothing', async () => {
		useElectron();
		await settingsStore.savePreferences({ workspacePanelWidth: 320.7 });
		expect(settingsStore.settings.app.workspacePanelWidth).toBe(320);
		await settingsStore.savePreferences({ workspacePanelWidth: 320.2 });
		await settingsStore.savePreferences({ fileSearchSource: 'wiki' });
		expect(saveProviderSettings).toHaveBeenCalledOnce();

		await settingsStore.savePreferences({ workspacePanelWidth: 320, hasSeenIntro: true });
		expect(saveProviderSettings).toHaveBeenLastCalledWith(
			{ app: { hasSeenIntro: true } },
			undefined
		);
	});

	it('saves shortcuts to localStorage without Electron', async () => {
		const binding = { key: 'k', meta: true, ctrl: false, shift: false, alt: false };
		await settingsStore.savePreferences({
			shortcuts: { ...draft().shortcuts, openSettings: binding }
		});
		expect(stored().shortcuts.openSettings).toEqual(binding);
		expect(settingsStore.settings.shortcuts.openSettings).toEqual(binding);
	});

	it('merges into the stored localStorage document', async () => {
		const external = draft((s) => {
			s.cometmind.mcp.enabled = true;
			s.app.hasSeenIntro = true;
		});
		localStorage.setItem('cometline-settings', JSON.stringify(external));
		await settingsStore.savePreferences({ confirmCloseOnCmdW: false });
		expect(stored()).toEqual({
			...external,
			app: { ...external.app, confirmCloseOnCmdW: false }
		});
	});

	it('records and rethrows a failed write', async () => {
		useElectron();
		saveProviderSettings.mockRejectedValueOnce('nope');
		await expect(settingsStore.savePreferences({ confirmCloseOnCmdW: false })).rejects.toBe(
			'nope'
		);
		expect(settingsStore.error).toBe('Failed to save preference');
	});
});
