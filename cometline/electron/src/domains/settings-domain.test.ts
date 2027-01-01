import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { defaultSettings } from '../../../src/lib/features/settings/schema.js';
import type { ProviderConfig, ProviderSettings } from '../../../src/lib/types.js';
import {
	applyProviderEnvironmentOverrides,
	listRecentWorkspacePathValues,
	mergeSettingsDocuments,
	miniWindowStateFromSettings,
	providerEnvironmentOverrides,
	pruneWorkspaceStoreValues,
	rememberWorkspacePathValue,
	selectDefaultProviderAndModel,
	splitSettingsDocument,
	withMiniWindowState,
	writeJsonFileAtomic
} from './settings-domain.js';
import { createSettingsDomain } from './settings.js';

const temporaryDirectories: string[] = [];

afterEach(() => {
	for (const directory of temporaryDirectories.splice(0)) {
		fs.rmSync(directory, { force: true, recursive: true });
	}
});

function provider(id: string, options: Partial<ProviderConfig> = {}): ProviderConfig {
	return {
		id,
		name: id,
		method: 'openai',
		enabled: true,
		baseURL: `https://${id}.example.test/v1`,
		apiKey: `${id}-saved-key`,
		selectedModel: `${id}-selected`,
		models: [`${id}-saved`],
		enabledModels: [`${id}-saved`],
		...options
	};
}

function settingsWithProviders(providers: ProviderConfig[]): ProviderSettings {
	const settings = defaultSettings();
	settings.providers = providers;
	settings.defaultProviderId = providers[0]?.id ?? '';
	settings.defaultModelId = providers[0]?.enabledModels[0] ?? '';
	return settings;
}

function createTestDomain(
	homeDirectory: string,
	environment: Record<string, string | undefined> = {},
	showOpenDialog: () => Promise<{ canceled: boolean; filePaths: string[] }> = async () => ({
		canceled: true,
		filePaths: []
	}),
	fileSystem: typeof fs = fs
) {
	return createSettingsDomain({
		fs: fileSystem,
		path,
		homedir: () => homeDirectory,
		environment,
		processId: 9876,
		now: () => 1_700_000_000_000,
		readSavedPersonaId: () => 'minako',
		resolveNextPersonaId: (settings, current) =>
			settings.app?.personaId ?? current.app.personaId,
		resolveSystemPromptPath: (personaId) => `/souls/${personaId}.md`,
		getFocusedWindow: () => null,
		showOpenDialog
	});
}

describe('provider environment overrides', () => {
	it('applies provider, base URL, API key, and model overrides to the selected provider', () => {
		const settings = settingsWithProviders([provider('openai'), provider('anthropic')]);
		const result = applyProviderEnvironmentOverrides(
			settings,
			providerEnvironmentOverrides({
				COMETMIND_PROVIDER: ' anthropic ',
				COMETMIND_BASE_URL: ' https://override.example.test/v1 ',
				COMETMIND_API_KEY: ' cometmind-key ',
				OPENAI_API_KEY: ' openai-key ',
				ANTHROPIC_API_KEY: ' anthropic-key ',
				COMETMIND_MODEL: ' claude-characterization '
			})
		);
		expect(result.defaultProviderId).toBe('anthropic');
		expect(result.defaultModelId).toBe('claude-characterization');
		expect(result.providers[1]).toMatchObject({
			baseURL: 'https://override.example.test/v1',
			apiKey: 'cometmind-key',
			selectedModel: 'claude-characterization',
			enabledModels: ['claude-characterization']
		});
		expect(
			providerEnvironmentOverrides({
				OPENAI_API_KEY: 'openai',
				ANTHROPIC_API_KEY: 'anthropic'
			})
		).toMatchObject({ apiKey: 'openai' });
	});
});

describe('split settings documents', () => {
	it('moves desktop settings out and gives desktop fields precedence on merge', () => {
		const document = {
			providers: [{ id: 'openai' }],
			appearance: { theme: 'night' },
			shortcuts: { openSettings: { key: ',' } },
			app: { miniWindowSessionId: 'session-1' },
			cometmind: { systemPromptPath: '/saved/SOUL.md' }
		};
		const split = splitSettingsDocument(document);
		expect(split.settings).toEqual({
			providers: [{ id: 'openai' }],
			cometmind: { systemPromptPath: '/saved/SOUL.md' }
		});
		expect(split.desktop).toMatchObject({ app: { miniWindowSessionId: 'session-1' } });
		expect(
			mergeSettingsDocuments(split.settings, {
				...split.desktop,
				systemPromptPath: '/desktop/SOUL.md'
			})
		).toMatchObject({ cometmind: { systemPromptPath: '/desktop/SOUL.md' } });
	});
});

describe('atomic settings writes', () => {
	it('uses an indented 0600 temporary replacement file', () => {
		const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cometline-settings-'));
		temporaryDirectories.push(directory);
		const target = path.join(directory, 'cometline-settings.json');
		writeJsonFileAtomic(fs, target, { after: true }, 0o600, 4321);
		expect(fs.readFileSync(target, 'utf8')).toBe('{\n  "after": true\n}');
		expect(fs.statSync(target).mode & 0o777).toBe(0o600);
		expect(fs.existsSync(`${target}.4321.tmp`)).toBe(false);
	});
});

describe('default provider and model selection', () => {
	it('falls back from invalid preferences to the active runtime provider then first provider', () => {
		const current = settingsWithProviders([provider('current')]);
		const providers = [
			provider('disabled', { enabled: false, enabledModels: ['disabled-model'] }),
			provider('current', { enabledModels: ['current-first'] }),
			provider('other', { enabledModels: ['other-first'] })
		];
		expect(selectDefaultProviderAndModel(providers, current, 'other', 'other-first')).toEqual({
			defaultProviderId: 'other',
			defaultModelId: 'other-first'
		});
		expect(
			selectDefaultProviderAndModel(providers, current, 'disabled', 'disabled-model')
		).toEqual({
			defaultProviderId: 'current',
			defaultModelId: 'current-first'
		});
	});
});

describe('mini window settings', () => {
	it('persists valid state and retains the inactivity timeout', () => {
		const settings = defaultSettings();
		settings.app.miniWindowInactivityTimeoutMinutes = 45;
		const updated = withMiniWindowState(settings, {
			sessionId: 'session-42',
			lastActiveAt: -3.8
		});
		expect(miniWindowStateFromSettings(updated)).toEqual({
			sessionId: 'session-42',
			lastActiveAt: 0,
			inactivityTimeoutMinutes: 45
		});
	});
});

describe('recent workspace paths', () => {
	it('prunes unavailable paths and deduplicates resolved paths', () => {
		expect(
			pruneWorkspaceStoreValues(
				{ workspacePath: '/missing', recentPaths: ['/one', '/missing', '/two'] },
				(candidate) => candidate !== '/missing'
			)
		).toMatchObject({
			store: { workspacePath: '', recentPaths: ['/one', '/two'] },
			removedRecent: 1,
			clearedCurrent: true
		});
		expect(
			listRecentWorkspacePathValues(
				{
					workspacePath: '/current',
					recentPaths: ['/current', '/alias/project', '/project']
				},
				() => true,
				(candidate) => candidate.replace('/alias/project', '/project')
			)
		).toEqual(['/current', '/project']);
		expect(
			rememberWorkspacePathValue(
				{ workspacePath: '/old', recentPaths: ['/alias/project', '/other'] },
				'/project',
				(candidate) => candidate.replace('/alias/project', '/project')
			)
		).toEqual({ workspacePath: '/project', recentPaths: ['/project', '/other'] });
	});
});

describe('settings domain factory', () => {
	it('keeps the legacy prompt stable and desktop SOUL paths keyed by owner on switch', () => {
		const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cometline-domain-'));
		temporaryDirectories.push(home);
		const domain = createTestDomain(home);
		const settings = settingsWithProviders([provider('openai')]);
		settings.app.personas = {
			custom: [
				{
					id: 'nova',
					name: 'Nova',
					avatarPath: '',
					avatarToken: '',
					soulPath: '/souls/nova.md',
					createdAt: 1
				}
			]
		};
		const initial = domain.writeProviderSettings(settings);
		const switched = domain.writeProviderSettings({
			app: { ...initial.app, personaId: 'souma' }
		});
		expect(switched.cometmind.systemPromptPath).toBe(initial.cometmind.systemPromptPath);
		const read = (file: string) =>
			JSON.parse(fs.readFileSync(path.join(home, '.cometmind', file), 'utf8'));
		expect(read('cometline-desktop.json')).toMatchObject({
			app: { personaId: 'souma' },
			systemPromptPaths: {
				minako: '/souls/minako.md',
				souma: '/souls/souma.md',
				nova: '/souls/nova.md'
			}
		});
		const runtime = read('cometline-settings.json');
		expect(runtime).not.toHaveProperty('app');
		expect(runtime).not.toHaveProperty('systemPromptPaths');
		expect(runtime.cometmind.systemPromptPath).toBe('/souls/minako.md');
	});

	it('browses for a workspace without changing the stored default', async () => {
		const homeDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'cometline-domain-'));
		temporaryDirectories.push(homeDirectory);
		const storedWorkspace = path.join(homeDirectory, 'stored-workspace');
		const browsedWorkspace = path.join(homeDirectory, 'browsed-workspace');
		fs.mkdirSync(storedWorkspace);
		fs.mkdirSync(browsedWorkspace);
		const domain = createTestDomain(homeDirectory, {}, async () => ({
			canceled: false,
			filePaths: [browsedWorkspace]
		}));

		domain.writeStoredWorkspacePath(storedWorkspace);

		expect(await domain.browseWorkspacePath()).toBe(browsedWorkspace);
		expect(domain.getWorkspacePath()).toBe(storedWorkspace);
		expect(domain.listRecentWorkspacePaths()).toEqual([storedWorkspace]);
	});

	it('persists split settings, mini state, workspace store, and composer history without Electron lifecycle', () => {
		const homeDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'cometline-domain-'));
		temporaryDirectories.push(homeDirectory);
		const workspace = path.join(homeDirectory, 'workspace');
		fs.mkdirSync(workspace);
		const domain = createTestDomain(homeDirectory);
		const settings = defaultSettings();
		settings.app.miniWindowSessionId = 'persisted-mini-session';
		domain.writeProviderSettings(settings);
		expect(domain.readMiniWindowState().sessionId).toBe('persisted-mini-session');
		domain.touchMiniWindowActivity();
		expect(domain.readMiniWindowState().lastActiveAt).toBe(1_700_000_000_000);
		expect(domain.flushMiniWindowActivity().lastActiveAt).toBe(1_700_000_000_000);
		expect(domain.writeStoredWorkspacePath(workspace)).toBe(workspace);
		expect(domain.listRecentWorkspacePaths()).toEqual([workspace]);
		expect(
			domain.appendComposerHistoryEntry({ display: 'run tests', project: workspace })
		).toMatchObject({
			ok: true,
			entries: [{ workspacePath: workspace, timestamp: 1_700_000_000_000 }]
		});
		expect(domain.loadComposerHistoryEntries()).toHaveLength(1);
		const directory = path.join(homeDirectory, '.cometmind');
		expect(fs.statSync(path.join(directory, 'cometline-settings.json')).mode & 0o777).toBe(
			0o600
		);
		expect(fs.statSync(path.join(directory, 'cometline-desktop.json')).mode & 0o777).toBe(
			0o600
		);
	});
});

describe('desktop settings startup on disk', () => {
	function profile() {
		const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cometline-startup-'));
		temporaryDirectories.push(home);
		const dir = path.join(home, '.cometmind');
		fs.mkdirSync(dir);
		const desktop = path.join(dir, 'cometline-desktop.json');
		const runtime = path.join(dir, 'cometline-settings.json');
		const custom = ['orb', 'minako', 'souma', 'nova'].map((id, i) => ({
			id,
			name: id,
			avatarPath: `/avatars/${id}`,
			soulPath: `/souls/${id}.md`,
			createdAt: 1,
			job: `fixture-${i}`
		}));
		const hero = { presetId: 'custom', glowColor: '#112233', ringColor: '#445566' };
		const original = JSON.stringify({
			app: { personaId: 'souma', personas: { custom } },
			appearance: { heroComposer: hero, heroComposerByPersona: { nova: hero } }
		});
		fs.writeFileSync(desktop, original);
		fs.writeFileSync(runtime, '{}');
		const launch = (io = fs) =>
			createTestDomain(home, { COMETMIND_API_KEY: 'test-override' }, undefined, io);
		return {
			desktop,
			runtime,
			original,
			custom,
			hero,
			launch,
			backup: `${desktop}.pre-persona-preferences.bak`
		};
	}

	it('migrates once, preserves all jobs through startup, read and quit, and never saves env overrides', () => {
		const { desktop, runtime, original, custom, hero, launch, backup } = profile();
		const check = () => {
			const disk = JSON.parse(fs.readFileSync(desktop, 'utf8'));
			expect(disk.app.personaId).toBe('souma');
			expect(disk.app.personas.custom.length).toBe(custom.length);
			for (const [i, row] of custom.entries()) {
				const stored = disk.app.personas.custom[i];
				expect(stored.id).toBe(row.id);
				expect(stored.job === row.job).toBe(true);
				expect(
					stored.soulPath === row.soulPath && stored.avatarPath === row.avatarPath
				).toBe(true);
			}
			expect(disk.appearance).not.toHaveProperty('heroComposerByPersona');
			for (const id of ['nova', 'souma'])
				expect(disk.app.personas.preferences[id].heroComposer).toMatchObject(hero);
		};
		let inode: number | undefined;
		for (let i = 0; i < 2; i++) {
			const domain = launch();
			domain.initializeProviderSettings();
			check();
			inode ??= fs.statSync(desktop).ino;
			expect(fs.statSync(desktop).ino).toBe(inode);
			domain.readProviderSettings();
			check();
			domain.flushMiniWindowActivity();
			check();
		}
		expect(fs.readFileSync(runtime, 'utf8') === '{}').toBe(true);
		expect(fs.readFileSync(backup, 'utf8') === original).toBe(true);
		expect(fs.statSync(backup).mode & 0o777).toBe(0o600);
	});

	it.each([
		'{',
		'null',
		'[]',
		'{"app":false}',
		'{"app":{"personas":{"preferences":{"nova":{"defaultModel":false}}}}}',
		'{"appearance":{"heroComposerByPersona":{"nova":{"glowColor":123}}}}',
		'{"app":{"personas":{"custom":{}}}}',
		'{"app":{"personas":{"custom":[{"id":"nova","job":42}]}}}'
	])('blocks startup and saves for invalid desktop %#', (raw) => {
		const { desktop, runtime, launch } = profile();
		fs.writeFileSync(desktop, raw);
		expect(() => launch().initializeProviderSettings()).toThrow();
		expect(() => launch().writeProviderSettings({})).toThrow();
		expect(fs.readFileSync(desktop, 'utf8') === raw).toBe(true);
		expect(fs.readFileSync(runtime, 'utf8') === '{}').toBe(true);
	});

	it('creates missing files without inventing an Orb override and leaves a clean restart alone', () => {
		const { desktop, runtime, launch } = profile();
		fs.unlinkSync(desktop);
		fs.unlinkSync(runtime);
		const startup = launch().initializeProviderSettings();
		expect(startup.app.personas.custom).toHaveLength(0);
		expect(startup.app.personas.preferences).toEqual({});
		expect(fs.readFileSync(runtime, 'utf8').includes('test-override')).toBe(false);
		const noWrites = launch({
			...fs,
			renameSync() {
				throw new Error('unexpected write');
			}
		});
		expect(() => noWrites.initializeProviderSettings()).not.toThrow();
	});

	it('retains model import markers, empty jobs and a deliberate clear across two startups', () => {
		const { launch, desktop, runtime, original } = profile();
		const seed = JSON.parse(original);
		seed.app.personas.custom[1].job = '';
		const model = { providerId: 'a:b', modelId: 'c:d' };
		seed.app.personas.preferences = {
			nova: { defaultModel: model, modelImported: true },
			orb: { legacyModelId: 'unresolved' }
		};
		fs.writeFileSync(desktop, JSON.stringify(seed));
		const first = launch();
		first.initializeProviderSettings();
		const saved = first.readSavedProviderSettings();
		const prefs = saved.app.personas.preferences!;
		expect(prefs.nova.defaultModel).toEqual(model);
		delete prefs.nova.defaultModel;
		delete prefs.nova.heroComposer;
		delete saved.app.personas.custom[0].job;
		first.writeProviderSettings({ app: saved.app });
		first.touchMiniWindowActivity();
		first.flushMiniWindowActivity();
		const second = launch().initializeProviderSettings();
		expect(second.app.personas.preferences?.nova).toEqual({ modelImported: true });
		expect(second.app.personas.preferences?.orb).toEqual({ legacyModelId: 'unresolved' });
		expect(second.app.personas.custom[0].job === seed.app.personas.custom[0].job).toBe(true);
		expect(second.app.personas.custom[1].job === '').toBe(true);
		expect(fs.readFileSync(runtime, 'utf8').includes('test-override')).toBe(false);
		expect(
			'heroComposerByPersona' in JSON.parse(fs.readFileSync(desktop, 'utf8')).appearance
		).toBe(false);
	});

	it.each(['{', '{"providers":false}', '{"providers":[{"id":"test","apiKey":false}]}'])(
		'does not touch either document for invalid provider settings %#',
		(raw) => {
			const { launch, desktop, runtime, original } = profile();
			fs.writeFileSync(runtime, raw);
			expect(() => launch().initializeProviderSettings()).toThrow();
			expect(() => launch().writeProviderSettings({})).toThrow();
			expect(fs.readFileSync(desktop, 'utf8') === original).toBe(true);
			expect(fs.readFileSync(runtime, 'utf8') === raw).toBe(true);
		}
	);

	it('stops before writing either document when a private backup cannot be created', () => {
		const { launch, desktop, runtime, original, backup } = profile();
		const domain = launch({
			...fs,
			linkSync() {
				throw new Error('backup denied');
			}
		});
		expect(() => domain.writeProviderSettings({})).toThrow('backup denied');
		expect(fs.readFileSync(desktop, 'utf8') === original).toBe(true);
		expect(fs.readFileSync(runtime, 'utf8') === '{}').toBe(true);
		expect(fs.existsSync(backup)).toBe(false);
		launch().initializeProviderSettings();
		expect(fs.readFileSync(backup, 'utf8') === original).toBe(true);
	});

	it('does not replace a newer desktop edit between the initial read and publish', () => {
		const { launch, desktop, runtime, original } = profile();
		const updated = JSON.parse(original);
		updated.app.personas.custom[2].job = 'updated-fixture';
		const latest = JSON.stringify(updated);
		const domain = launch({
			...fs,
			linkSync(from, to) {
				fs.linkSync(from, to);
				fs.writeFileSync(desktop, latest);
			}
		});
		expect(() => domain.writeProviderSettings({})).toThrow('changed during save');
		expect(fs.readFileSync(desktop, 'utf8') === latest).toBe(true);
		expect(fs.readFileSync(runtime, 'utf8') === '{}').toBe(true);
		const retried = launch().initializeProviderSettings();
		expect(retried.app.personas.custom[2].job === updated.app.personas.custom[2].job).toBe(
			true
		);
	});

	it.each(['rename', 'job mismatch'])(
		'rolls both documents back on %s and can retry',
		(failure) => {
			const { desktop, runtime, original, launch, backup } = profile();
			let fail = true;
			const domain = launch({
				...fs,
				renameSync(from, to) {
					if (to === desktop && fail) {
						fail = false;
						if (failure === 'rename') throw new Error('simulated failure');
						fs.renameSync(from, to);
						const disk = JSON.parse(fs.readFileSync(desktop, 'utf8'));
						disk.app.personas.custom[2].job = '';
						fs.writeFileSync(desktop, JSON.stringify(disk));
						return;
					}
					fs.renameSync(from, to);
				}
			});
			expect(() => domain.writeProviderSettings({})).toThrow();
			expect(fs.readFileSync(desktop, 'utf8') === original).toBe(true);
			expect(fs.readFileSync(runtime, 'utf8') === '{}').toBe(true);
			domain.writeProviderSettings({});
			expect(fs.readFileSync(backup, 'utf8') === original).toBe(true);
		}
	);
});
