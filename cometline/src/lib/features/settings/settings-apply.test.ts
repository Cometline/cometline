import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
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
		resolve(
			dirname(fileURLToPath(import.meta.url)),
			'../../../../../cometmind/internal/settingsapply/testdata/apply-cases.json'
		),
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

describe('settingsApplyAction', () => {
	const before = normalizeSettings(defaultSettings());

	it('classifies by diff when no exception is given', () => {
		const after = structuredClone(before);
		after.cometmind.mcp.enabled = true;
		expect(settingsApplyAction(before, before)).toBe('none');
		expect(settingsApplyAction(before, after)).toBe('reload');
	});

	it('restarts for the setup wizard even when nothing changed', () => {
		expect(settingsApplyAction(before, before, 'setup-wizard')).toBe('restart');
	});

	it('rejects unknown exceptions', () => {
		expect(parseSettingsApplyException(undefined)).toBeUndefined();
		expect(parseSettingsApplyException('setup-wizard')).toBe('setup-wizard');
		expect(() => parseSettingsApplyException('restart')).toThrow();
		expect(() => parseSettingsApplyException({ runtimeAction: 'none' })).toThrow();
	});
});
