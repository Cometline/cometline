// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import type { MemorySettings } from '#lib/client/cometmind.js';
import type { RuntimeReloadOutcome } from '#lib/client/settings.js';
import type { ProviderSettings } from '#lib/types.js';

const mocks = vi.hoisted(() => ({
	putMemorySettings: vi.fn(),
	getRuntimeSettings: vi.fn(),
	patchRuntimeSettings: vi.fn()
}));
vi.mock('#lib/client/settings.js', () => ({
	getRuntimeSettings: mocks.getRuntimeSettings,
	patchRuntimeSettings: mocks.patchRuntimeSettings,
	fetchProviderModels: vi.fn()
}));
vi.mock('#lib/client/personas.js', () => ({
	listPersonas: vi.fn(async () => {
		throw new Error('offline');
	}),
	patchPersonaPreferences: vi.fn()
}));
vi.mock('#lib/client/cometmind.js', () => ({
	lookupModelCatalog: vi.fn(async () => []),
	putMemorySettings: mocks.putMemorySettings
}));
vi.mock('#lib/retention/storage-retention-sync.js', () => ({
	runStorageRetentionAndSyncSessions: vi.fn()
}));

import { settingsStore } from '#lib/stores/settings.svelte.js';
import { defaultSettings, normalizeSettings } from './schema';
import { desktopPart, runtimePart, type DesktopPatch } from './settings-patch';
import { createSettingsController } from './settings-controller.svelte';
import type { MemoryPanelRef } from './settings-panel-types';

function initialSettings(): ProviderSettings {
	const settings = defaultSettings();
	for (const provider of settings.providers) {
		if (provider.id !== 'openai' && provider.id !== 'anthropic') continue;
		provider.enabled = true;
		provider.models = ['one', 'two'];
		provider.enabledModels = ['one', 'two'];
	}
	settings.providers.push({
		id: 'custom',
		name: 'Custom',
		method: 'openai-compatible',
		enabled: false,
		baseURL: '',
		apiKey: '',
		selectedModel: '',
		models: [],
		enabledModels: []
	});
	settings.defaultProviderId = 'openai';
	settings.defaultModelId = 'one';
	return normalizeSettings(settings);
}

function memorySettings(overrides: Partial<MemorySettings> = {}): MemorySettings {
	return {
		enabled: true,
		auto_extract: true,
		auto_retrieve: true,
		max_retrieved: 5,
		task_outcome_limit: 3,
		similarity_threshold: 0.5,
		extraction_model: '',
		lifecycle: {
			decay_half_life_days: 30,
			forget_threshold: 0.1,
			usage_boost_factor: 0.15,
			max_usage_boost: 2,
			max_memories: 500,
			compaction_target_ratio: 0.8,
			compaction_on_extract: true
		},
		embedding: { provider_id: '', provider: '', model: '', base_url: '', api_key: '' },
		...overrides
	};
}

type Doc = Record<string, unknown>;
const isDoc = (v: unknown): v is Doc => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** Applies a merge patch the way CometMind does. */
function merge(base: unknown, patch: unknown): unknown {
	if (!isDoc(patch)) return patch;
	if (Array.isArray(base)) {
		return base
			.filter((item: Doc) => patch[String(item.id)] !== null)
			.map((item: Doc) => merge(item, patch[String(item.id)] ?? {}));
	}
	const out: Doc = isDoc(base) ? { ...base } : {};
	for (const [key, value] of Object.entries(patch)) {
		if (value === null) delete out[key];
		else out[key] = merge(out[key], value);
	}
	return out;
}

let onDisk: ProviderSettings;
let revision = 0;
let forcedOutcome: RuntimeReloadOutcome | undefined;
const served = () => ({ settings: runtimePart(structuredClone(onDisk)), revision: `${revision}` });
const patchRuntime = mocks.patchRuntimeSettings;

const saveDesktopSettings = vi.fn(async (patch: DesktopPatch) => {
	onDisk = structuredClone({ ...onDisk, ...patch, app: { ...onDisk.app, ...patch.app } });
	return desktopPart(structuredClone(onDisk));
});

function useElectron(extra: Record<string, unknown> = {}) {
	Object.assign(window, { electronAPI: { saveDesktopSettings, ...extra } });
}

beforeEach(async () => {
	vi.clearAllMocks();
	localStorage.clear();
	forcedOutcome = undefined;
	onDisk = initialSettings();
	revision += 1;
	mocks.getRuntimeSettings.mockImplementation(async () => served());
	patchRuntime.mockImplementation(async (patch: Doc) => {
		const next = merge(onDisk, patch) as ProviderSettings;
		const action = next.cometmind.logLevel === onDisk.cometmind.logLevel ? 'reload' : 'restart';
		onDisk = structuredClone(next);
		revision += 1;
		return { ...served(), action, reload: forcedOutcome ?? { action, healthy: true } };
	});
	await settingsStore.load();
	mocks.putMemorySettings.mockImplementation(async (memory: MemorySettings) => memory);
});

afterEach(() => {
	Reflect.deleteProperty(window, 'electronAPI');
});

describe('dirty state', () => {
	it('tracks edits per tab and gates saving', () => {
		const controller = createSettingsController();
		expect(controller.hasPendingChanges).toBe(false);
		expect(controller.saveDisabled).toBe(true);

		controller.draft.cometmind.jobs.leaseMinutes += 1;
		expect(controller.hasPendingChanges).toBe(true);
		expect(controller.saveDisabled).toBe(false);
		expect(controller.navSectionDirty('app')).toBe(true);
		expect(controller.navSectionDirty('models')).toBe(false);
		expect(settingsStore.settings.cometmind.jobs.leaseMinutes).toBe(
			onDisk.cometmind.jobs.leaseMinutes
		);
	});

	it('recomputes inside a reactive effect', () => {
		const seen: boolean[] = [];
		let controller!: ReturnType<typeof createSettingsController>;
		const cleanup = $effect.root(() => {
			controller = createSettingsController();
			$effect(() => {
				seen.push(controller.saveDisabled);
			});
		});
		flushSync();
		controller.draft.appearance.terminal.fontSize = 20;
		flushSync();
		controller.draft = { ...controller.draft, appearance: initialSettings().appearance };
		flushSync();
		cleanup();
		expect(seen).toEqual([true, false, true]);
	});

	it('includes the memory panel and waits while it is busy', () => {
		const controller = createSettingsController({
			getMemoryPanel: () => ({ isDirty: () => true, isBusy: () => true })
		});
		expect(controller.navSectionDirty('memory')).toBe(true);
		expect(controller.saveDisabled).toBe(false);
		controller.selectSection('memory');
		expect(controller.saveDisabled).toBe(true);
	});

	it('clears stale model role pins when the draft is replaced', () => {
		const controller = createSettingsController();
		controller.draft = {
			...controller.draft,
			cometmind: { ...controller.draft.cometmind, titleProviderId: 'custom' }
		};
		expect(controller.draft.cometmind.titleProviderId).toBe('');
	});
});

describe('save', () => {
	beforeEach(() => useElectron());

	it('flushes panel fields, saves without choosing an action, and reports the outcome', async () => {
		const controller = createSettingsController({
			getCometmindPanel: () => ({
				syncFields: () => (controller.draft.defaultModelId = 'two')
			})
		});
		controller.selectedProviderId = 'anthropic';
		controller.modelSearch = 'tw';

		await controller.save();

		expect(patchRuntime).toHaveBeenCalledWith({ defaultModelId: 'two' }, undefined);
		expect(controller.status).toBe('Changes saved. CometMind reloaded.');
		expect(controller.hasPendingChanges).toBe(false);
		expect(controller.selectedProviderId).toBe('anthropic');
		expect(controller.modelSearch).toBe('tw');
		expect(controller.cometmindPanelKey).toBe(1);
	});

	it('reports a restart and keeps the tab that started the save', async () => {
		const controller = createSettingsController();
		controller.selectSection('app');
		controller.draft.cometmind.logLevel = 'debug';
		const pending = controller.save();
		controller.selectSection('connector');
		await pending;
		expect(controller.activeSection).toBe('app');
		expect(controller.status).toBe('Changes saved. CometMind restarted.');
	});

	it('moves the selection off a removed provider', async () => {
		const controller = createSettingsController();
		controller.selectedProviderId = 'custom';
		controller.draft.providers = controller.draft.providers.filter((p) => p.id !== 'custom');
		await controller.save();
		expect(controller.selectedProviderId).toBe(controller.draft.providers[0].id);
	});

	it('keeps the draft when the write fails', async () => {
		const controller = createSettingsController();
		controller.draft.defaultModelId = 'two';
		patchRuntime.mockRejectedValueOnce(new Error('disk full'));
		await expect(controller.save()).rejects.toThrow('disk full');
		expect(controller.draft.defaultModelId).toBe('two');
		expect(controller.hasPendingChanges).toBe(true);
	});

	it('saves runtime settings to CometMind and appearance locally in browser mode', async () => {
		Reflect.deleteProperty(window, 'electronAPI');
		const controller = createSettingsController();
		controller.draft.defaultModelId = 'two';
		controller.draft.appearance.terminal.fontSize = 20;
		await controller.save();
		expect(onDisk.defaultModelId).toBe('two');
		const local = JSON.parse(localStorage.getItem('cometline-settings')!);
		expect(local.appearance.terminal.fontSize).toBe(20);
		expect(local).not.toHaveProperty('defaultModelId');
		expect(controller.status).toBe('Changes saved. CometMind reloaded.');
	});
});

describe('memory save', () => {
	beforeEach(() => useElectron());

	function open(panel: MemoryPanelRef) {
		const controller = createSettingsController({ getMemoryPanel: () => panel });
		controller.selectSection('memory');
		return controller;
	}

	it('reads only isDirty while deriving dirty state', () => {
		const buildSavePayload = vi.fn(() => memorySettings());
		const controller = open({ isDirty: () => true, buildSavePayload });
		expect(controller.saveDisabled).toBe(false);
		expect(controller.navSectionDirty('memory')).toBe(true);
		expect(buildSavePayload).not.toHaveBeenCalled();
	});

	it('saves memory settings to the file and the runtime', async () => {
		const payload = memorySettings({ max_retrieved: 9 });
		const applySavedMemory = vi.fn();
		const controller = open({ buildSavePayload: () => payload, applySavedMemory });
		await controller.save();
		expect(onDisk.cometmind.memory.maxRetrieved).toBe(9);
		expect(mocks.putMemorySettings).toHaveBeenCalledWith(payload);
		expect(applySavedMemory).toHaveBeenCalledWith(payload);
		expect(controller.status).toBe('Changes saved. CometMind reloaded.');
	});

	it('shows memory save failures as status', async () => {
		const controller = open({});
		await controller.save();
		expect(controller.status).toBe('Memory settings are not available');

		mocks.putMemorySettings.mockRejectedValueOnce(new Error('re-embed needed'));
		const failing = open({ buildSavePayload: () => memorySettings() });
		await failing.save();
		expect(failing.status).toBe('re-embed needed');
	});
});

describe('persistDraftForRuntime', () => {
	beforeEach(() => useElectron());

	it('saves the draft with overrides', async () => {
		const controller = createSettingsController();
		await controller.persistDraftForRuntime({ mcp: { enabled: true, servers: [] } });
		expect(onDisk.cometmind.mcp.enabled).toBe(true);
		expect(controller.draft.cometmind.mcp.enabled).toBe(true);
	});

	it('fails when the reload fell back to a restart', async () => {
		forcedOutcome = { action: 'restart-fallback', healthy: true, error: 'boom' };
		const controller = createSettingsController();
		await expect(
			controller.persistDraftForRuntime({ mcp: { enabled: true, servers: [] } })
		).rejects.toThrow('CometMind had to restart instead of reloading in place: boom');
	});
});

describe('followExternal', () => {
	async function changeElsewhere() {
		onDisk.cometmind.jobs.leaseMinutes += 5;
		revision += 1;
		await settingsStore.refreshRuntime();
	}

	it('adopts outside changes into a clean draft', async () => {
		const controller = createSettingsController();
		await changeElsewhere();
		controller.followExternal(settingsStore.settings);
		expect(controller.draft.cometmind.jobs.leaseMinutes).toBe(
			onDisk.cometmind.jobs.leaseMinutes
		);
		expect(controller.hasPendingChanges).toBe(false);
		expect(controller.memoryPanelKey).toBe(1);
	});

	it('keeps a dirty draft and saves without reverting outside changes', async () => {
		const controller = createSettingsController();
		controller.draft.defaultModelId = 'two';
		await changeElsewhere();
		const outside = onDisk.cometmind.jobs.leaseMinutes;
		controller.followExternal(settingsStore.settings);
		expect(controller.draft.defaultModelId).toBe('two');
		await controller.save();
		expect(onDisk.defaultModelId).toBe('two');
		expect(onDisk.cometmind.jobs.leaseMinutes).toBe(outside);
	});
});

describe('discard', () => {
	it('restores saved settings and remounts the panels', () => {
		const controller = createSettingsController();
		controller.draft.providers = [
			...controller.draft.providers,
			{ ...controller.draft.providers[0], id: 'unsaved' }
		];
		controller.selectedProviderId = 'unsaved';
		controller.modelSearch = 'x';
		controller.discard();
		expect(controller.hasPendingChanges).toBe(false);
		expect(controller.selectedProviderId).toBe(controller.draft.providers[0].id);
		expect(controller.modelSearch).toBe('');
		expect([controller.cometmindPanelKey, controller.memoryPanelKey]).toEqual([1, 1]);
		expect(controller.status).toBe('Discarded unsaved changes.');
		controller.selectSection('app');
		expect(controller.status).toBe('');
	});
});

describe('instant edits', () => {
	it('saves one preference and leaves pending edits unsaved', async () => {
		useElectron();
		const controller = createSettingsController();
		controller.draft.defaultModelId = 'two';
		await controller.setPreference('confirmBeforeDeletingMedia', false);
		expect(onDisk.app.confirmBeforeDeletingMedia).toBe(false);
		expect(onDisk.defaultModelId).toBe('one');
		expect(controller.draft.app.confirmBeforeDeletingMedia).toBe(false);
		expect(controller.status).toBe('Gallery media will delete without confirmation.');
		expect(controller.hasPendingChanges).toBe(true);

		await controller.setPreference('fileSearchSource', 'workspace');
		expect(controller.status).toBe('File search defaults to workspace.');
	});

	it('reports a failed preference save', async () => {
		useElectron();
		const controller = createSettingsController();
		saveDesktopSettings.mockRejectedValueOnce('nope');
		await controller.setPreference('confirmCloseOnCmdW', false);
		expect(controller.status).toBe('Failed to save close preference');
	});

	it('saves shortcuts at once', async () => {
		useElectron();
		const controller = createSettingsController();
		const binding = { key: 'k', meta: true, ctrl: false, shift: false, alt: false };
		await controller.updateShortcut('openSettings', binding);
		expect(onDisk.shortcuts.openSettings).toEqual(binding);
		expect(controller.hasPendingChanges).toBe(false);
		expect(controller.status).toBe('Shortcut updated and saved.');
	});

	it('loads and applies native preferences', async () => {
		useElectron({
			getOpenAtLogin: async () => ({ openAtLogin: true }),
			setOpenAtLogin: async () => ({ openAtLogin: false }),
			getScreenCaptureAccess: async () => ({ status: 'denied', preferred: false }),
			setScreenCapturePreferred: async () => ({ status: 'granted', preferred: true }),
			openScreenCaptureSettings: async () => true
		});
		const controller = createSettingsController();
		controller.loadDesktopPreferences();
		await vi.waitFor(() => expect(controller.screenCaptureStatus).toBe('denied'));
		expect(controller.draft.app.openAtLogin).toBe(true);

		await controller.setOpenAtLogin(false);
		expect(controller.draft.app.openAtLogin).toBe(false);
		expect(controller.status).toBe('Cometline will no longer open at login.');

		await controller.setScreenCapturePreferred(true);
		expect(controller.draft.app.screenCapturePreferred).toBe(true);
		expect(controller.status).toBe('Screen capture is allowed.');

		await controller.openScreenCaptureSettings();
		expect(controller.screenCaptureStatus).toBe('denied');
	});
});
