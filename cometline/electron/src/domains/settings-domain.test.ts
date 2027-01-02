import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { defaultSettings } from '../../../src/lib/features/settings/schema.js';
import {
	listRecentWorkspacePathValues,
	miniWindowPatch,
	miniWindowStateFromSettings,
	pruneWorkspaceStoreValues,
	rememberWorkspacePathValue,
	writeJsonFileAtomic
} from './settings-domain.js';
import { createSettingsDomain } from './settings.js';

const temporaryDirectories: string[] = [];

afterEach(() => {
	for (const directory of temporaryDirectories.splice(0)) {
		fs.rmSync(directory, { force: true, recursive: true });
	}
});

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
		getFocusedWindow: () => null,
		showOpenDialog
	});
}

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

describe('mini window settings', () => {
	it('persists valid state and retains the inactivity timeout', () => {
		const settings = defaultSettings();
		settings.app.miniWindowInactivityTimeoutMinutes = 45;
		const updated = {
			app: {
				...settings.app,
				...miniWindowPatch({ sessionId: 'session-42', lastActiveAt: -3.8 })
			}
		};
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

	it('persists desktop settings, mini state, workspace store, and composer history without Electron lifecycle', () => {
		const homeDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'cometline-domain-'));
		temporaryDirectories.push(homeDirectory);
		const workspace = path.join(homeDirectory, 'workspace');
		fs.mkdirSync(workspace);
		const domain = createTestDomain(homeDirectory);
		domain.writeDesktopSettings({ app: { miniWindowSessionId: 'persisted-mini-session' } });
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
		expect(fs.existsSync(path.join(directory, 'cometline-settings.json'))).toBe(false);
		expect(fs.statSync(path.join(directory, 'cometline-desktop.json')).mode & 0o777).toBe(
			0o600
		);
	});
});

describe('desktop settings on disk', () => {
	const personas = {
		custom: [{ id: 'nova', name: 'Nova', soulPath: '/souls/nova.md', createdAt: 1 }],
		preferences: { nova: { discord: { enabled: true, botToken: 'fixture-token' } } }
	};
	const hero = { presetId: 'custom', glowColor: '#112233', ringColor: '#445566' };
	const legacy = {
		app: { personaId: 'nova', personas },
		appearance: { heroComposer: hero, heroComposerByPersona: { nova: hero } },
		systemPromptPaths: { nova: '/souls/nova.md' }
	};
	const read = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'));

	function profile(contents?: unknown) {
		const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cometline-startup-'));
		temporaryDirectories.push(home);
		const dir = path.join(home, '.cometmind');
		fs.mkdirSync(dir);
		const desktop = path.join(dir, 'cometline-desktop.json');
		const runtime = path.join(dir, 'cometline-settings.json');
		const original = JSON.stringify(contents ?? {});
		if (contents) fs.writeFileSync(desktop, original);
		const launch = (io = fs) => createTestDomain(home, {}, undefined, io);
		return {
			desktop,
			runtime,
			original,
			launch,
			backup: `${desktop}.pre-runtime-personas.bak`
		};
	}

	it('creates a clean file without persona data and leaves runtime settings to CometMind', () => {
		const { launch, desktop, runtime } = profile();
		const first = launch();
		first.initializeDesktopSettings();
		expect(first.createdDesktopSettings()).toBe(true);
		const second = launch();
		second.initializeDesktopSettings();
		expect(second.createdDesktopSettings()).toBe(false);
		const stored = read(desktop);
		expect(Object.keys(stored).sort()).toEqual(['app', 'appearance', 'shortcuts']);
		expect(stored.app).not.toHaveProperty('personas');
		expect(stored.appearance).not.toHaveProperty('heroComposer');
		expect(fs.existsSync(runtime)).toBe(false);
	});

	it('keeps legacy persona data untouched for CometMind and hides it from windows', () => {
		const { launch, desktop, original, backup } = profile(legacy);
		const domain = launch();
		const started = domain.initializeDesktopSettings();
		expect(started.app.personaId).toBe('nova');
		expect(fs.readFileSync(desktop, 'utf8')).toBe(original);

		const saved = domain.writeDesktopSettings({ app: { personaId: 'orb' } });
		domain.touchMiniWindowActivity();
		domain.flushMiniWindowActivity();
		expect(JSON.stringify([started, saved])).not.toContain('fixture-token');
		expect(read(desktop)).toMatchObject({
			...legacy,
			app: { personaId: 'orb', personas }
		});
		expect(fs.readFileSync(backup, 'utf8')).toBe(original);
	});

	it('carries over desktop keys from an old combined file without writing to it', () => {
		const { launch, desktop, runtime } = profile();
		const combined = JSON.stringify({ providers: [], app: legacy.app });
		fs.writeFileSync(runtime, combined);
		expect(launch().initializeDesktopSettings().app.personaId).toBe('nova');
		expect(read(desktop).app.personas).toEqual(personas);
		expect(fs.readFileSync(runtime, 'utf8')).toBe(combined);
	});

	it('keeps omitted fields and ignores runtime keys and rosters in a patch', () => {
		const { launch, desktop } = profile(legacy);
		const domain = launch();
		domain.writeDesktopSettings({ app: { hasSeenIntro: true } });
		const saved = domain.writeDesktopSettings({
			providers: [],
			app: { openAtLogin: true, personas: { members: [] } }
		} as never);
		expect(saved.app).toMatchObject({ hasSeenIntro: true, openAtLogin: true });
		expect(read(desktop)).not.toHaveProperty('providers');
		expect(read(desktop).app.personas).toEqual(personas);
	});

	it('refuses a malformed document', () => {
		const { launch } = profile({ app: [] });
		expect(() => launch().initializeDesktopSettings()).toThrow('Invalid stored settings');
	});

	it('stops before writing when a private backup cannot be created', () => {
		const { launch, desktop, original, backup } = profile(legacy);
		const domain = launch({
			...fs,
			linkSync() {
				throw new Error('backup denied');
			}
		});
		expect(() => domain.writeDesktopSettings({})).toThrow('backup denied');
		expect(fs.readFileSync(desktop, 'utf8')).toBe(original);
		expect(fs.existsSync(backup)).toBe(false);
	});

	it('does not replace a newer edit between the initial read and publish', () => {
		const { launch, desktop } = profile(legacy);
		const latest = JSON.stringify({ app: { personaId: 'souma' } });
		const domain = launch({
			...fs,
			linkSync(from, to) {
				fs.linkSync(from, to);
				fs.writeFileSync(desktop, latest);
			}
		});
		expect(() => domain.writeDesktopSettings({})).toThrow('changed during save');
		expect(fs.readFileSync(desktop, 'utf8')).toBe(latest);
	});

	it.each(['rename', 'mismatch'])('rolls back on %s and can retry', (failure) => {
		const { desktop, original, launch } = profile(legacy);
		let fail = true;
		const domain = launch({
			...fs,
			renameSync(from, to) {
				if (to === desktop && fail) {
					fail = false;
					if (failure === 'rename') throw new Error('simulated failure');
					fs.renameSync(from, to);
					fs.writeFileSync(desktop, '{}');
					return;
				}
				fs.renameSync(from, to);
			}
		});
		expect(() => domain.writeDesktopSettings({})).toThrow();
		expect(fs.readFileSync(desktop, 'utf8')).toBe(original);
		domain.writeDesktopSettings({});
		expect(read(desktop).app.personas).toEqual(personas);
	});
});
