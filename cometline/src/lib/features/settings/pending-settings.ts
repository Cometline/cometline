import type { AppSettings, ProviderSettings } from '#lib/types.js';
import { normalizeCometMindSettings } from './schema.js';

export type SettingsSection = 'models' | 'memory' | 'connector' | 'personas' | 'shortcuts' | 'app';

/** The tab that edits a pending-save field, or `untracked` for fields saved outside the draft. */
type Owner = SettingsSection | 'untracked';

type Owners<T> = { [K in keyof T]-?: Ownership<T[K]> };

type Ownership<T> = T extends readonly unknown[]
	? Owner
	: T extends object
		? Owner | { owner: Owner; except: Partial<Owners<T>> } | { each: Owners<T> }
		: Owner;

/** Every settings field is declared here once; a new field without an owner fails type checking. */
const OWNERSHIP = {
	providers: 'models',
	defaultModelId: 'models',
	defaultProviderId: 'models',
	appearance: { owner: 'app', except: { heroComposer: 'untracked' } },
	shortcuts: 'untracked',
	app: { owner: 'untracked', except: { miniWindowInactivityTimeoutMinutes: 'app' } },
	cometmind: {
		each: {
			systemPromptPath: 'app',
			logLevel: 'app',
			titleProviderId: 'models',
			titleModelId: 'models',
			acp: 'app',
			skills: {
				owner: 'app',
				except: { synthesisProviderId: 'models', synthesisModel: 'models' }
			},
			memory: {
				owner: 'memory',
				except: { extractionProviderId: 'models', extractionModel: 'models' }
			},
			storage: 'app',
			gateway: {
				each: { discord: { owner: 'app', except: { enabled: 'untracked' } } }
			},
			mcp: 'connector',
			jobs: 'app',
			autonomy: { owner: 'app', except: { providerId: 'models', modelId: 'models' } },
			scheduler: 'app',
			generation: 'models'
		}
	}
} as const satisfies Owners<ProviderSettings>;

/** Desktop preferences that save immediately. Persona state has its own writers. */
export type InstantPreferences = Partial<
	Omit<AppSettings, keyof (typeof OWNERSHIP)['app']['except'] | 'personaId' | 'personas'> &
		Pick<ProviderSettings, 'shortcuts'>
>;

type Rule = Owner | { owner: Owner; except: Rules } | { each: Rules };
type Rules = { [key: string]: Rule | undefined };
type Doc = Record<string, unknown>;

function collect(rule: Rule, before: unknown, after: unknown, dirty: Set<SettingsSection>) {
	if (typeof rule === 'string') {
		if (rule !== 'untracked' && !dirty.has(rule) && snapshot(before) !== snapshot(after)) {
			dirty.add(rule);
		}
		return;
	}
	const left = (before ?? {}) as Doc;
	const right = (after ?? {}) as Doc;
	const rules = 'each' in rule ? rule.each : rule.except;
	for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
		const child = rules[key] ?? ('owner' in rule ? rule.owner : undefined);
		if (child) collect(child, left[key], right[key], dirty);
	}
}

function snapshot(value: unknown): string {
	return JSON.stringify(value ?? null);
}

function comparable(settings: ProviderSettings): ProviderSettings {
	return { ...settings, cometmind: normalizeCometMindSettings(settings.cometmind) };
}

/** Pure: safe to call from `$derived`. */
export function pendingSections(
	draft: ProviderSettings,
	persisted: ProviderSettings
): ReadonlySet<SettingsSection> {
	const dirty = new Set<SettingsSection>();
	collect({ each: OWNERSHIP }, comparable(persisted), comparable(draft), dirty);
	return dirty;
}

export const SECTION_PERSISTENCE_HINTS: Record<
	SettingsSection,
	{ pending?: string; instant?: string; action?: string }
> = {
	models: {
		pending: 'Provider config and model roles',
		action: 'Fetch models and Codex sign-in'
	},
	memory: {
		pending: 'Retrieval, lifecycle, and embedding settings',
		instant: 'Adding or deleting individual memories',
		action: 'Compaction preview and run'
	},
	connector: {
		pending: 'Default and custom MCP connectors',
		action: 'Connect, test, and refresh MCP servers'
	},
	personas: { instant: 'Save each persona in its editor' },
	shortcuts: {
		instant: 'Every shortcut binding'
	},
	app: {
		pending: 'Runtime, skills, appearance, session storage, and mini window timeout',
		instant: 'Open at login, screen capture preference',
		action: 'Export, import, workspace, and updates'
	}
};
