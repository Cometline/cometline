import { describe, expect, it } from 'vitest';
import { defaultSettings, normalizeSettings } from '#lib/features/settings/schema.js';
import type { ProviderSettings } from '#lib/types.js';
import { pendingSections, type SettingsSection } from './pending-settings';

type Doc = Record<string, unknown>;

const base = normalizeSettings(defaultSettings());

function dirtyAfter(edit: (draft: ProviderSettings) => void): SettingsSection[] {
	const draft = structuredClone(base);
	edit(draft);
	return [...pendingSections(draft, base)];
}

function isDoc(value: unknown): value is Doc {
	return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Groups saved as a whole by another writer, or pinned by normalization. */
const WHOLE_GROUPS = new Set(['shortcuts', 'app.personas', 'appearance.heroComposer']);

const UNTRACKED = new Set([
	'shortcuts',
	'appearance.heroComposer',
	'app.openAtLogin',
	'app.hasSeenIntro',
	'app.hasCompletedSetup',
	'app.hasDismissedSetupWizard',
	'app.personaId',
	'app.personas',
	'app.miniWindowSessionId',
	'app.miniWindowLastActiveAt',
	'app.workspacePanelWidth',
	'app.workspacePanelRatio',
	'app.confirmCloseOnCmdW',
	'app.confirmBeforeDeletingChats',
	'app.confirmBeforeDeletingMedia',
	'app.fileSearchSource',
	'app.screenCapturePreferred',
	'cometmind.gateway.discord.enabled'
]);

// normalizeCometMindSettings always resets these, so no edit can reach them.
const PINNED = new Set([
	'cometmind.skills.roots',
	'cometmind.skills.includeOpenCode',
	'cometmind.skills.includeClaude'
]);

const EDITS: Record<string, unknown> = {
	'cometmind.logLevel': 'debug',
	'cometmind.acp.defaultHarness': 'codex',
	'cometmind.mcp.servers': [{ id: 'fs', name: 'fs', enabled: true, transport: 'stdio' }],
	'appearance.terminal.theme': 'dracula',
	'app.fileSearchSource': 'content',
	providers: [{ ...base.providers[0], name: 'Renamed' }]
};

function fields(doc: Doc, prefix = ''): { path: string; value: unknown }[] {
	return Object.entries(doc).flatMap(([key, value]) => {
		const path = prefix + key;
		return isDoc(value) && !WHOLE_GROUPS.has(path)
			? fields(value, `${path}.`)
			: [{ path, value }];
	});
}

function edited(path: string, value: unknown): unknown {
	if (path in EDITS) return EDITS[path];
	if (typeof value === 'boolean') return !value;
	if (typeof value === 'number') return Number.isInteger(value) ? value + 1 : value / 2;
	if (typeof value === 'string') return `${value}edited`;
	if (Array.isArray(value)) return [...value, 'edited'];
	return { edited: true };
}

function dirtyAfterEditing(path: string, value: unknown) {
	return dirtyAfter((draft) => {
		const keys = path.split('.');
		const leaf = keys.pop()!;
		let parent = draft as unknown as Doc;
		for (const key of keys) parent = parent[key] as Doc;
		parent[leaf] = edited(path, value);
	});
}

describe('pendingSections', () => {
	it('finds nothing in an untouched draft', () => {
		expect(dirtyAfter(() => {})).toEqual([]);
	});

	const all = fields(base as unknown as Doc);

	it.each(all.filter(({ path }) => !UNTRACKED.has(path) && !PINNED.has(path)))(
		'marks exactly one tab for $path',
		({ path, value }) => {
			expect(dirtyAfterEditing(path, value)).toHaveLength(1);
		}
	);

	it.each(all.filter(({ path }) => UNTRACKED.has(path) || PINNED.has(path)))(
		'marks no tab for $path',
		({ path, value }) => {
			expect(dirtyAfterEditing(path, value)).toEqual([]);
		}
	);

	it('lists only fields that exist', () => {
		const paths = new Set(all.map(({ path }) => path));
		expect(
			[...UNTRACKED, ...PINNED, ...Object.keys(EDITS)].filter((p) => !paths.has(p))
		).toEqual([]);
	});

	it.each<[SettingsSection, (draft: ProviderSettings) => void]>([
		['models', (d) => (d.providers[0].name = 'Renamed')],
		['models', (d) => (d.cometmind.generation.image.model = 'other')],
		['models', (d) => (d.cometmind.memory.extractionModel = 'other')],
		['models', (d) => (d.cometmind.autonomy.modelId = 'other')],
		['models', (d) => (d.cometmind.skills.synthesisModel = 'other')],
		['memory', (d) => (d.cometmind.memory.maxRetrieved += 1)],
		['connector', (d) => (d.cometmind.mcp.enabled = true)],
		['app', (d) => (d.cometmind.jobs.leaseMinutes += 1)],
		['app', (d) => (d.cometmind.autonomy.enabled = true)],
		['app', (d) => (d.cometmind.scheduler.enabled = true)],
		['app', (d) => (d.cometmind.gateway.discord.botToken = 'token')],
		['app', (d) => (d.appearance.terminal.fontSize = 14)],
		['app', (d) => (d.appearance.responseCompleteSound.volume = 0.25)],
		['app', (d) => (d.app.miniWindowInactivityTimeoutMinutes = 45)]
	])('marks %s for an edit made on that tab (%#)', (section, edit) => {
		expect(dirtyAfter(edit)).toEqual([section]);
	});

	it('ignores edits that normalization undoes', () => {
		expect(dirtyAfter((d) => (d.cometmind.titleModelId = '  '))).toEqual([]);
	});
});
