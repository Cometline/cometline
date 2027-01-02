import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type { ProviderSettings } from '#lib/types.js';

vi.mock('#lib/client/cometmind.js', () => ({
	lookupModelCatalog: vi.fn(async () => []),
	putMemorySettings: vi.fn()
}));
vi.mock('#lib/retention/storage-retention-sync.js', () => ({
	runStorageRetentionAndSyncSessions: vi.fn()
}));

import { createSettingsSaver } from '../../../electron/src/domains/settings-apply.js';
import { createSettingsDomain } from '../../../electron/src/domains/settings.js';
import { settingsStore } from './settings.svelte';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-save-'));

afterEach(() => {
	vi.unstubAllGlobals();
	fs.rmSync(home, { recursive: true, force: true });
});

it('keeps an external runtime change when a stale renderer saves a preference', async () => {
	const settings = createSettingsDomain({
		fs,
		path,
		homedir: () => home,
		environment: {},
		processId: 4242,
		now: () => 1_700_000_000_000,
		readSavedPersonaId: () => 'orb',
		resolveNextPersonaId: (next, current) => next.app?.personaId ?? current.app.personaId,
		resolveSystemPromptPath: () => '/souls/a.md',
		getFocusedWindow: () => null,
		showOpenDialog: async () => ({ canceled: true, filePaths: [] })
	});
	const initial = settings.initializeProviderSettings();
	initial.app.hasSeenIntro = true;
	settings.writeProviderSettings(initial);

	const cometMind = {
		start: vi.fn(),
		stop: vi.fn(async () => {}),
		reload: vi.fn(async () => ({ action: 'reload' as const, healthy: true })),
		waitForHealth: vi.fn(async () => true),
		syncDiscordGateway: vi.fn(async () => {})
	};
	const saveProviderSettings = vi.fn(
		createSettingsSaver({
			settings,
			cometMind,
			shortcuts: { refreshGlobalShortcuts: vi.fn() },
			applicationMenuTray: { configureApplicationMenu: vi.fn() },
			windows: { applyOpenAtLoginSetting: vi.fn() },
			broadcastProviderSettingsChanged: vi.fn()
		})
	);
	vi.stubGlobal('window', { electronAPI: { saveProviderSettings } });
	settingsStore.apply(settings.readProviderSettings());

	// An agent rewrites the runtime file; the renderer is not told.
	const file = path.join(home, '.cometmind', 'cometline-settings.json');
	const external = JSON.parse(fs.readFileSync(file, 'utf8')) as ProviderSettings;
	external.cometmind.mcp.enabled = true;
	external.cometmind.logLevel = 'debug';
	fs.writeFileSync(file, JSON.stringify(external));

	await settingsStore.savePreferences({ confirmBeforeDeletingMedia: false });

	expect(await saveProviderSettings.mock.results[0].value).toMatchObject({
		action: 'none',
		reload: null
	});
	for (const current of [settings.readProviderSettings(), settingsStore.settings]) {
		expect(current.cometmind.mcp.enabled).toBe(true);
		expect(current.cometmind.logLevel).toBe('debug');
		expect(current.app.confirmBeforeDeletingMedia).toBe(false);
		expect(current.app.hasSeenIntro).toBe(true);
	}
	expect(cometMind.reload).not.toHaveBeenCalled();
	expect(cometMind.stop).not.toHaveBeenCalled();
});
