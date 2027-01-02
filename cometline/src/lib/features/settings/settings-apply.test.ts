import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProviderSettings } from '#lib/types.js';
import { defaultCometMindSettings, defaultSettings, normalizeSettings } from './schema';
import {
	classifySettingsChange,
	parseSettingsApplyException,
	settingsApplyAction,
	type RuntimeApplyAction
} from './settings-apply';

type Doc = Record<string, unknown>;

// settingsapply.Classify runs the same table in shared_cases_test.go.
const table = JSON.parse(
	readFileSync(
		resolve(process.cwd(), '../cometmind/internal/settingsapply/testdata/apply-cases.json'),
		'utf8'
	)
) as {
	base: Doc;
	cases: {
		name: string;
		set: Doc;
		action: RuntimeApplyAction | 'unsupported';
		desktop?: RuntimeApplyAction;
		reason?: string;
	}[];
};

function setPath(doc: Doc, path: string, value: unknown) {
	const keys = path.split('.');
	const leaf = keys.pop()!;
	let parent = doc;
	for (const key of keys) parent = (parent[key] ??= {}) as Doc;
	parent[leaf] = value;
}

describe('classifySettingsChange shared cases', () => {
	it.each(table.cases)('$name', ({ set, action, desktop, reason }) => {
		expect(Boolean(desktop)).toBe(Boolean(reason));
		if (action === 'unsupported') expect(desktop).toBeDefined();
		const after = structuredClone(table.base);
		for (const [path, value] of Object.entries(set)) setPath(after, path, value);
		expect(classifySettingsChange(table.base, after)).toBe(desktop ?? action);
	});

	it('covers every runtime settings group', () => {
		const covered = new Set(
			table.cases.flatMap(({ set }) => Object.keys(set).map((path) => path.split('.')[1]))
		);
		expect(Object.keys(defaultCometMindSettings()).filter((key) => !covered.has(key))).toEqual(
			[]
		);
	});

	it('treats an undefined value like a missing one', () => {
		expect(
			classifySettingsChange(
				{ cometmind: { mcp: {} } },
				{ cometmind: { mcp: { a: undefined } } }
			)
		).toBe('none');
	});
});

function withEmbedding(settings: ProviderSettings): ProviderSettings {
	const next = structuredClone(settings);
	next.cometmind.memory.embedding = {
		providerId: 'openai',
		provider: 'openai',
		model: 'text-embedding-3-small',
		baseURL: '',
		apiKey: ''
	};
	const openai = next.providers.find((provider) => provider.id === 'openai')!;
	openai.enabled = true;
	openai.models = [...openai.models, 'text-embedding-3-small'];
	openai.enabledModels = [...openai.enabledModels, 'text-embedding-3-small'];
	return normalizeSettings(next);
}

describe('settingsApplyAction', () => {
	const before = normalizeSettings(defaultSettings());

	it('classifies by diff when no exception is given', () => {
		expect(settingsApplyAction(before, before)).toBe('none');
		expect(settingsApplyAction(before, withEmbedding(before))).toBe('reload');
	});

	it('restarts for the setup wizard even when nothing changed', () => {
		expect(settingsApplyAction(before, before, 'setup-wizard')).toBe('restart');
	});

	it('skips the reload for an embedding the memory API already applied', () => {
		const after = withEmbedding(before);
		expect(after.defaultProviderId).toBe('openai');
		expect(settingsApplyAction(before, after, 'memory-embedding-applied')).toBe('none');
	});

	it('still applies unrelated changes saved with an applied embedding', () => {
		const otherProvider = withEmbedding(before);
		otherProvider.providers.find((provider) => provider.id === 'anthropic')!.apiKey = 'new';
		expect(settingsApplyAction(before, otherProvider, 'memory-embedding-applied')).toBe(
			'reload'
		);

		const sameProvider = withEmbedding(before);
		sameProvider.providers.find((provider) => provider.id === 'openai')!.apiKey = 'new';
		expect(settingsApplyAction(before, sameProvider, 'memory-embedding-applied')).toBe(
			'reload'
		);

		const memory = withEmbedding(before);
		memory.cometmind.memory.maxRetrieved += 1;
		expect(settingsApplyAction(before, memory, 'memory-embedding-applied')).toBe('reload');

		const logLevel = withEmbedding(before);
		logLevel.cometmind.logLevel = 'debug';
		expect(settingsApplyAction(before, logLevel, 'memory-embedding-applied')).toBe('restart');
	});

	it('rejects unknown exceptions', () => {
		expect(parseSettingsApplyException(undefined)).toBeUndefined();
		expect(parseSettingsApplyException('setup-wizard')).toBe('setup-wizard');
		expect(() => parseSettingsApplyException('restart')).toThrow();
		expect(() => parseSettingsApplyException({ runtimeAction: 'none' })).toThrow();
	});
});
