// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemorySettings } from '#lib/client/cometmind.js';
import type { DesktopPatch } from '#lib/features/settings/settings-patch.js';
import type { ProviderSettings } from '#lib/types.js';

const mocks = vi.hoisted(() => ({
	putMemorySettings: vi.fn(),
	retention: vi.fn(),
	getRuntimeSettings: vi.fn(),
	patchRuntimeSettings: vi.fn(),
	listPersonas: vi.fn(),
	connection: { status: 'idle', reconnect: vi.fn(), check: vi.fn() }
}));

vi.mock('#lib/client/cometmind.js', () => ({
	lookupModelCatalog: vi.fn(async () => []),
	putMemorySettings: mocks.putMemorySettings
}));
vi.mock('#lib/client/settings.js', () => ({
	getRuntimeSettings: mocks.getRuntimeSettings,
	patchRuntimeSettings: mocks.patchRuntimeSettings,
	fetchProviderModels: vi.fn()
}));
vi.mock('#lib/client/personas.js', () => ({
	listPersonas: mocks.listPersonas,
	patchPersonaPreferences: vi.fn()
}));
vi.mock('#lib/retention/storage-retention-sync.js', () => ({
	runStorageRetentionAndSyncSessions: mocks.retention
}));
vi.mock('./runtime.svelte', () => ({ connectionState: mocks.connection }));

import { settingsStore } from './settings.svelte';
import { defaultSettings, normalizeSettings } from '#lib/features/settings/schema.js';
import { desktopPart, runtimePart } from '#lib/features/settings/settings-patch.js';
import { rosterWith } from '#lib/personas/roster.test-helper.js';

const saveDesktopSettings = vi.fn();
let revision = 0;

const served = (settings: ProviderSettings) => ({
	settings: runtimePart(settings),
	revision: `r${++revision}`
});

function draft(edit: (settings: ProviderSettings) => void = () => {}) {
	const next = normalizeSettings(settingsStore.settings);
	edit(next);
	return next;
}

function useElectron() {
	saveDesktopSettings.mockImplementation(async (patch: DesktopPatch) =>
		desktopPart(draft((s) => Object.assign(s, patch, { app: { ...s.app, ...patch.app } })))
	);
	Object.assign(window, { electronAPI: { saveDesktopSettings } });
}

function stored(): ProviderSettings {
	return JSON.parse(localStorage.getItem('cometline-settings')!);
}

const enableMcp = () => draft((s) => (s.cometmind.mcp.enabled = true));

beforeEach(async () => {
	vi.clearAllMocks();
	localStorage.clear();
	mocks.connection.status = 'idle';
	mocks.getRuntimeSettings.mockResolvedValue(served(defaultSettings()));
	mocks.listPersonas.mockResolvedValue(rosterWith([]));
	await settingsStore.load();
});

afterEach(() => {
	vi.useRealTimers();
	Reflect.deleteProperty(window, 'electronAPI');
});

describe('settingsStore.save', () => {
	it('sends only the changed fields to CometMind and returns the action it took', async () => {
		useElectron();
		const next = enableMcp();
		const reload = { action: 'reload', healthy: true };
		mocks.patchRuntimeSettings.mockResolvedValueOnce({
			...served(next),
			action: 'reload',
			reload
		});

		const pending = settingsStore.save(next);
		expect(settingsStore.isSaving).toBe(true);

		expect(await pending).toEqual({ settings: next, action: 'reload', reload });
		expect(mocks.patchRuntimeSettings).toHaveBeenCalledWith(
			{ cometmind: { mcp: { enabled: true } } },
			undefined
		);
		expect(saveDesktopSettings).not.toHaveBeenCalled();
		expect(settingsStore.settings.cometmind.mcp.enabled).toBe(true);
		expect(settingsStore.isSaving).toBe(false);
		expect(mocks.connection.reconnect).not.toHaveBeenCalled();
	});

	it('does not revert changes made elsewhere since the draft began', async () => {
		const base = draft();
		const next = enableMcp();
		const external = draft((s) => (s.cometmind.logLevel = 'debug'));
		mocks.getRuntimeSettings.mockResolvedValueOnce(served(external));
		await settingsStore.refreshRuntime();
		mocks.patchRuntimeSettings.mockResolvedValueOnce({
			...served(next),
			action: 'reload',
			reload: null
		});
		await settingsStore.save(next, { base });
		expect(mocks.patchRuntimeSettings).toHaveBeenCalledWith(
			{ cometmind: { mcp: { enabled: true } } },
			undefined
		);
	});

	it('forwards an exception and waits for CometMind after a restart', async () => {
		vi.useFakeTimers();
		const next = draft();
		mocks.patchRuntimeSettings.mockResolvedValueOnce({
			...served(next),
			action: 'restart',
			reload: { action: 'restart', healthy: true }
		});
		mocks.getRuntimeSettings.mockRejectedValueOnce(new Error('down'));
		mocks.getRuntimeSettings.mockResolvedValueOnce(served(enableMcp()));
		const pending = settingsStore.save(next, { exception: 'setup-wizard' });
		await vi.runAllTimersAsync();
		expect((await pending).reload).toEqual({ action: 'restart', healthy: true });
		expect(mocks.patchRuntimeSettings).toHaveBeenCalledWith({}, 'setup-wizard');
		expect(mocks.connection.reconnect).toHaveBeenCalledOnce();
		expect(settingsStore.settings.cometmind.mcp.enabled).toBe(true);
	});

	it('saves memory settings and runs retention when the runtime is ready', async () => {
		mocks.connection.status = 'ready';
		const memory = { enabled: true } as MemorySettings;
		mocks.putMemorySettings.mockResolvedValueOnce({ enabled: false });
		const result = await settingsStore.save(draft(), { memory });
		expect(mocks.putMemorySettings).toHaveBeenCalledWith(memory);
		expect(result.memory).toEqual({ enabled: false });
		expect(mocks.retention).toHaveBeenCalledOnce();
		expect(mocks.patchRuntimeSettings).not.toHaveBeenCalled();
	});

	it('records a failed write and keeps the previous settings', async () => {
		mocks.patchRuntimeSettings.mockRejectedValueOnce(new Error('disk full'));
		await expect(settingsStore.save(enableMcp())).rejects.toThrow('disk full');
		expect(settingsStore.error).toBe('disk full');
		expect(settingsStore.isSaving).toBe(false);
		expect(settingsStore.settings.cometmind.mcp.enabled).toBe(false);
	});

	it('keeps client preferences in localStorage without Electron', async () => {
		const result = await settingsStore.save(
			draft((s) => (s.app.miniWindowInactivityTimeoutMinutes = 45))
		);
		expect(result.action).toBe('none');
		expect(mocks.patchRuntimeSettings).not.toHaveBeenCalled();
		expect(Object.keys(stored()).sort()).toEqual(['app', 'appearance', 'shortcuts']);
		expect(stored().app).not.toHaveProperty('personas');

		settingsStore.apply(defaultSettings());
		await settingsStore.load();
		expect(settingsStore.settings.app.miniWindowInactivityTimeoutMinutes).toBe(45);
	});
});

describe('following CometMind', () => {
	it('skips a revision it already shows', async () => {
		const next = served(enableMcp());
		mocks.getRuntimeSettings.mockResolvedValueOnce(next);
		await settingsStore.refreshRuntime(next.revision);
		mocks.getRuntimeSettings.mockClear();
		await settingsStore.refreshRuntime(next.revision);
		expect(mocks.getRuntimeSettings).not.toHaveBeenCalled();
		expect(settingsStore.settings.cometmind.mcp.enabled).toBe(true);
	});

	it('loads client preferences while CometMind is down and catches up later', async () => {
		localStorage.setItem('cometline-settings', JSON.stringify({ app: { hasSeenIntro: true } }));
		mocks.getRuntimeSettings.mockRejectedValueOnce(new Error('down'));
		mocks.listPersonas.mockRejectedValueOnce(new Error('down'));
		await settingsStore.load();
		expect(settingsStore.error).toBe('');
		expect(settingsStore.settings.app.hasSeenIntro).toBe(true);
		mocks.getRuntimeSettings.mockResolvedValueOnce(served(enableMcp()));
		await settingsStore.refreshRuntime();
		expect(settingsStore.settings.cometmind.mcp.enabled).toBe(true);
	});
});

describe('awaitRuntime', () => {
	it('retries until CometMind serves its settings', async () => {
		vi.resetModules();
		const { settingsStore: fresh } = await import('./settings.svelte');
		vi.useFakeTimers();
		mocks.getRuntimeSettings.mockRejectedValueOnce(new Error('down'));
		fresh.awaitRuntime();
		await vi.advanceTimersByTimeAsync(1000);
		expect(fresh.runtimeLoaded).toBe(false);
		await vi.advanceTimersByTimeAsync(1000);
		expect(fresh.runtimeLoaded).toBe(true);
		await vi.advanceTimersByTimeAsync(5000);
		expect(mocks.getRuntimeSettings).toHaveBeenCalledTimes(3);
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
		expect(saveDesktopSettings).toHaveBeenCalledWith({
			app: { confirmBeforeDeletingMedia: false }
		});
		expect(mocks.retention).not.toHaveBeenCalled();
	});

	it('installs the document Electron returns', async () => {
		useElectron();
		const reply = draft((s) => {
			s.app.hasSeenIntro = true;
			s.app.miniWindowSessionId = 'from-disk';
		});
		saveDesktopSettings.mockResolvedValueOnce(desktopPart(reply));
		await settingsStore.savePreferences({ hasSeenIntro: true });
		expect(settingsStore.settings.app.miniWindowSessionId).toBe('from-disk');
	});

	it('normalizes values and skips writes that change nothing', async () => {
		useElectron();
		await settingsStore.savePreferences({ workspacePanelWidth: 320.7 });
		expect(settingsStore.settings.app.workspacePanelWidth).toBe(320);
		await settingsStore.savePreferences({ workspacePanelWidth: 320.2 });
		await settingsStore.savePreferences({ fileSearchSource: 'wiki' });
		expect(saveDesktopSettings).toHaveBeenCalledOnce();

		await settingsStore.savePreferences({ workspacePanelWidth: 320, hasSeenIntro: true });
		expect(saveDesktopSettings).toHaveBeenLastCalledWith({ app: { hasSeenIntro: true } });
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
		const external = draft((s) => (s.app.hasSeenIntro = true));
		localStorage.setItem('cometline-settings', JSON.stringify(external));
		await settingsStore.savePreferences({ confirmCloseOnCmdW: false });
		expect(stored().app).toMatchObject({ hasSeenIntro: true, confirmCloseOnCmdW: false });
	});

	it('records and rethrows a failed write', async () => {
		useElectron();
		saveDesktopSettings.mockRejectedValueOnce('nope');
		await expect(settingsStore.savePreferences({ confirmCloseOnCmdW: false })).rejects.toBe(
			'nope'
		);
		expect(settingsStore.error).toBe('Failed to save preference');
	});
});
