import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>());
vi.mock('electron', () => ({
	ipcMain: {
		on: vi.fn(),
		handle: (channel: string, handler: (...args: unknown[]) => unknown) =>
			handlers.set(channel, handler)
	},
	desktopCapturer: {},
	shell: {},
	systemPreferences: {}
}));

import { normalizeSettings } from '../../../src/lib/features/settings/schema.js';
import type { ProviderSettings } from '../../../src/lib/types.js';
import type { RuntimeReloadOutcome, SaveProviderSettingsResult } from '../shared/api.js';
import { INVOKE_CHANNELS } from '../shared/ipc-channels.js';
import { registerRuntimeIpcHandlers, type RuntimeIpcDependencies } from './runtime-ipc.js';
import { createSettingsDomain } from './settings.js';

let home: string;
let promptPath: string;
let calls: string[];

function setup(environment: Record<string, string> = {}) {
	const settings = createSettingsDomain({
		fs,
		path,
		homedir: () => home,
		environment,
		processId: 4242,
		now: () => 1_700_000_000_000,
		readSavedPersonaId: () => 'orb',
		resolveNextPersonaId: (next, current) => next.app?.personaId ?? current.app.personaId,
		resolveSystemPromptPath: () => promptPath,
		getFocusedWindow: () => null,
		showOpenDialog: async () => ({ canceled: true, filePaths: [] })
	});
	const initial = settings.initializeProviderSettings();
	for (const id of ['openai', 'anthropic']) {
		const provider = initial.providers.find((candidate) => candidate.id === id)!;
		provider.enabled = true;
		provider.models = ['one', 'two'];
		provider.enabledModels = ['one', 'two'];
	}
	settings.writeProviderSettings({ ...initial, defaultProviderId: 'openai' });

	const record = (name: string) =>
		vi.fn((..._args: unknown[]) => {
			calls.push(name);
		});
	const cometMind = {
		stop: vi.fn(async () => void calls.push('stop')),
		start: record('start'),
		reload: vi.fn(async (): Promise<RuntimeReloadOutcome> => {
			calls.push('reload');
			return { action: 'reload', healthy: true };
		}),
		waitForHealth: vi.fn(async () => {
			calls.push('health');
			return true;
		}),
		syncDiscordGateway: vi.fn(async (_settings: unknown) => void calls.push('gateway'))
	};
	const deps = {
		settings,
		cometMind,
		shortcuts: { refreshGlobalShortcuts: record('shortcuts') },
		applicationMenuTray: { configureApplicationMenu: record('menu') },
		windows: { applyOpenAtLoginSetting: record('login') },
		broadcastProviderSettingsChanged: record('broadcast')
	};
	registerRuntimeIpcHandlers(deps as unknown as RuntimeIpcDependencies);

	// What the renderer sends back: its own normalized copy of the stored document.
	const draft = () => normalizeSettings(settings.readProviderSettings());
	const save = async (next: ProviderSettings, exception?: unknown) =>
		(await handlers.get(INVOKE_CHANNELS.saveProviderSettings)!(
			{},
			next,
			exception
		)) as SaveProviderSettingsResult;
	return { settings, deps, cometMind, draft, save };
}

beforeEach(() => {
	home = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-apply-'));
	promptPath = '/souls/a.md';
	calls = [];
	handlers.clear();
});

afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

describe('saving settings over IPC', () => {
	it('leaves the runtime alone for desktop-only changes', async () => {
		const { settings, deps, draft, save } = setup();
		const next = draft();
		next.app.openAtLogin = true;
		next.appearance.caretTrail.enabled = false;

		const result = await save(next);

		expect(result).toMatchObject({ action: 'none', reload: null });
		expect(settings.readProviderSettings().app.openAtLogin).toBe(true);
		expect(calls).toEqual(['shortcuts', 'menu', 'gateway', 'login', 'broadcast']);
		expect(deps.windows.applyOpenAtLoginSetting).toHaveBeenCalledWith(true);
		expect(deps.broadcastProviderSettingsChanged).toHaveBeenCalledWith(result.settings);
	});

	it.each<Record<string, string>>([
		{},
		{ OPENAI_API_KEY: 'env-key' },
		{ COMETMIND_PROVIDER: 'anthropic', COMETMIND_MODEL: 'env-model' }
	])('finds no runtime change in an untouched document with env %o', async (environment) => {
		const { draft, save } = setup(environment);
		const next = draft();
		next.app.workspacePanelWidth = 400;
		expect((await save(next)).action).toBe('none');
	});

	it('reloads when only the default model changes', async () => {
		const { cometMind, draft, save } = setup();
		const next = draft();
		next.defaultModelId = 'two';

		const result = await save(next);

		expect(result.action).toBe('reload');
		expect(result.reload).toEqual({ action: 'reload', healthy: true });
		expect(result.settings.defaultModelId).toBe('two');
		expect(cometMind.stop).not.toHaveBeenCalled();
		expect(calls).toEqual(['shortcuts', 'menu', 'reload', 'gateway', 'login', 'broadcast']);
	});

	it('reports a reload that fell back to a restart', async () => {
		const { cometMind, draft, save } = setup();
		const outcome = { action: 'restart-fallback', healthy: false, error: 'boom' } as const;
		cometMind.reload.mockResolvedValueOnce(outcome);
		const next = draft();
		next.cometmind.mcp.enabled = true;
		expect(await save(next)).toMatchObject({ action: 'reload', reload: outcome });
	});

	it('restarts the sidecar when the log level changes', async () => {
		const { draft, save } = setup();
		const next = draft();
		next.cometmind.logLevel = 'debug';
		expect(await save(next)).toMatchObject({
			action: 'restart',
			reload: { action: 'restart', healthy: true }
		});
		expect(calls).toEqual([
			'shortcuts',
			'menu',
			'stop',
			'start',
			'health',
			'gateway',
			'login',
			'broadcast'
		]);
	});

	it('syncs only the gateway for gateway changes', async () => {
		const { cometMind, draft, save } = setup();
		const next = draft();
		next.cometmind.gateway.discord.botToken = 'token';
		expect(await save(next)).toMatchObject({
			action: 'gateway',
			reload: { action: 'gateway', healthy: true }
		});
		expect(cometMind.reload).not.toHaveBeenCalled();
		expect(cometMind.syncDiscordGateway).toHaveBeenCalledOnce();
	});

	it('reloads when the packaged prompt path moves', async () => {
		const { settings, draft, save } = setup();
		const next = draft();
		const read = settings.readProviderSettings;
		let reads = 0;
		settings.readProviderSettings = () => {
			if (reads++ === 1) promptPath = '/souls/b.md';
			return read();
		};
		expect((await save(next)).action).toBe('reload');
	});

	it('keeps the stored space and roster', async () => {
		const { settings, draft, save } = setup();
		const stored = settings.readProviderSettings().app;
		const next = draft();
		next.app.personaId = 'other';
		next.app.personas = { custom: [], preferences: { orb: { modelImported: true } } };
		const { settings: saved } = await save(next);
		expect(saved.app.personaId).toBe(stored.personaId);
		expect(saved.app.personas).toEqual(stored.personas);
	});

	it('restarts for the setup wizard', async () => {
		const { cometMind, draft, save } = setup();
		expect((await save(draft(), 'setup-wizard')).action).toBe('restart');
		expect(cometMind.stop).toHaveBeenCalledOnce();
	});

	it('stores an already applied embedding without reloading', async () => {
		const { cometMind, draft, save } = setup();
		const next = draft();
		next.cometmind.memory.embedding = {
			providerId: 'openai',
			provider: 'openai',
			model: 'text-embedding-3-small',
			baseURL: '',
			apiKey: ''
		};
		const openai = next.providers.find((provider) => provider.id === 'openai')!;
		openai.models.push('text-embedding-3-small');
		openai.enabledModels.push('text-embedding-3-small');

		const result = await save(next, 'memory-embedding-applied');

		expect(result).toMatchObject({ action: 'none', reload: null });
		expect(result.settings.cometmind.memory.embedding.model).toBe('text-embedding-3-small');
		expect(cometMind.reload).not.toHaveBeenCalled();
	});

	it('rejects a caller-chosen action before writing', async () => {
		const { settings, draft, save } = setup();
		const next = draft();
		next.defaultModelId = 'two';
		await expect(save(next, { runtimeAction: 'none' })).rejects.toThrow(
			'Unknown settings apply exception'
		);
		expect(settings.readProviderSettings().defaultModelId).toBe('one');
		expect(calls).toEqual([]);
	});
});
