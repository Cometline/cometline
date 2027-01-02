import type { AppSettings, ProviderSettings } from '#lib/types.js';

/** A whole document, or only the fields to change. Omitted fields keep their stored values. */
export type SettingsPatch = Partial<Omit<ProviderSettings, 'app'>> & {
	app?: Partial<AppSettings>;
};

export type RuntimeApplyAction = 'none' | 'reload' | 'restart' | 'gateway';

/** The only save whose action ignores the diff: first-run setup always starts a fresh sidecar. */
export type SettingsApplyException = 'setup-wizard';

export function parseSettingsApplyException(value: unknown): SettingsApplyException | undefined {
	if (value === undefined || value === null) return undefined;
	if (value !== 'setup-wizard') throw new Error('Unknown settings apply exception');
	return value;
}

type Doc = Record<string, unknown>;

const DESKTOP_KEYS = new Set(['appearance', 'shortcuts', 'app']);
// Read once when the sidecar process starts.
const PROCESS_KEYS = ['host', 'port', 'logLevel'];

function asDoc(value: unknown): Doc {
	return value && typeof value === 'object' && !Array.isArray(value) ? (value as Doc) : {};
}

function canonical(value: unknown): string {
	return JSON.stringify(value ?? null, (_key, inner: unknown) => {
		if (!inner || typeof inner !== 'object' || Array.isArray(inner)) return inner;
		const doc = inner as Doc;
		return Object.fromEntries(
			Object.keys(doc)
				.sort()
				.map((key) => [key, doc[key]])
		);
	});
}

function changed(before: unknown, after: unknown): boolean {
	return canonical(before) !== canonical(after);
}

function without(doc: Doc, key: string): Doc {
	const { [key]: _dropped, ...rest } = doc;
	return rest;
}

/** Mirrors settingsapply.Classify; both run cometmind/internal/settingsapply/testdata/apply-cases.json. */
export function classifySettingsChange(beforeDoc: object, afterDoc: object): RuntimeApplyAction {
	const before = asDoc(beforeDoc);
	const after = asDoc(afterDoc);
	const beforeRuntime = asDoc(before.cometmind);
	const afterRuntime = asDoc(after.cometmind);

	if (PROCESS_KEYS.some((key) => changed(beforeRuntime[key], afterRuntime[key]))) {
		return 'restart';
	}
	const topLevelKeys = new Set([...Object.keys(before), ...Object.keys(after)]);
	for (const key of topLevelKeys) {
		if (key === 'cometmind' || DESKTOP_KEYS.has(key)) continue;
		if (changed(before[key], after[key])) return 'reload';
	}
	if (changed(without(beforeRuntime, 'gateway'), without(afterRuntime, 'gateway'))) {
		return 'reload';
	}
	return changed(beforeRuntime.gateway, afterRuntime.gateway) ? 'gateway' : 'none';
}

export function settingsApplyAction(
	before: ProviderSettings,
	after: ProviderSettings,
	exception?: SettingsApplyException
): RuntimeApplyAction {
	return exception === 'setup-wizard' ? 'restart' : classifySettingsChange(before, after);
}
