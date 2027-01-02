// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import type { MemorySettings } from '#lib/client/cometmind.js';
import type { RuntimeReloadOutcome } from '#lib/electron-api.js';
import type { ProviderSettings } from '#lib/types.js';

const mocks = vi.hoisted(() => ({ putMemorySettings: vi.fn() }));
vi.mock('#lib/client/cometmind.js', () => ({
	lookupModelCatalog: vi.fn(async () => []),
	putMemorySettings: mocks.putMemorySettings
}));
vi.mock('#lib/retention/storage-retention-sync.js', () => ({
	runStorageRetentionAndSyncSessions: vi.fn()
}));

import { settingsStore } from '#lib/stores/settings.svelte.js';
import { defaultSettings, normalizeSettings } from './schema';
import { settingsApplyAction, type SettingsApplyException } from './settings-apply';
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

let onDisk: ProviderSettings;
let forcedOutcome: RuntimeReloadOutcome | undefined;
const saveProviderSettings = vi.fn(
	async (settings: ProviderSettings, exception?: SettingsApplyException) => {
		const action = settingsApplyAction(onDisk, settings, exception);
		onDisk = structuredClone(settings);
		const reload = forcedOutcome ?? (action === 'none' ? null : { action, healthy: true });
		return { settings: structuredClone(settings), action, reload };
	}
);

function useElectron(extra: Record<string, unknown> = {}) {
	Object.assign(window, { electronAPI: { saveProviderSettings, ...extra } });
}

beforeEach(() => {
	vi.clearAllMocks();
	localStorage.clear();
	forcedOutcome = undefined;
	onDisk = initialSettings();
	settingsStore.apply(onDisk);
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

		expect(saveProviderSettings).toHaveBeenCalledWith(
			expect.objectContaining({ defaultModelId: 'two' }),
			undefined
		);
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
		saveProviderSettings.mockRejectedValueOnce(new Error('disk full'));
		await expect(controller.save()).rejects.toThrow('disk full');
		expect(controller.draft.defaultModelId).toBe('two');
		expect(controller.hasPendingChanges).toBe(true);
	});

	it('saves to localStorage in browser mode', async () => {
		Reflect.deleteProperty(window, 'electronAPI');
		const controller = createSettingsController();
		controller.draft.defaultModelId = 'two';
		await controller.save();
		expect(JSON.parse(localStorage.getItem('cometline-settings')!).defaultModelId).toBe('two');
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

	it('mirrors an applied embedding without a reload', async () => {
		const controller = open({});
		await controller.persistMemoryEmbedding({
			provider_id: 'openai',
			provider: 'openai',
			model: 'text-embedding-3-small',
			base_url: ''
		});
		expect(saveProviderSettings.mock.calls[0][1]).toBe('memory-embedding-applied');
		expect((await saveProviderSettings.mock.results[0].value).action).toBe('none');
		expect(onDisk.cometmind.memory.embedding.model).toBe('text-embedding-3-small');
		expect(onDisk.providers.find((p) => p.id === 'openai')!.enabledModels).toContain(
			'text-embedding-3-small'
		);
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
		await expect(controller.persistDraftForRuntime()).rejects.toThrow(
			'CometMind had to restart instead of reloading in place: boom'
		);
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
		saveProviderSettings.mockRejectedValueOnce('nope');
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
			openScreenCaptureSettings: async () => true,
			selectWorkspacePath: async () => '/picked'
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

		await controller.pickGatewayWorkspace();
		expect(controller.draft.cometmind.gateway.discord.workspacePath).toBe('/picked');
	});
});
