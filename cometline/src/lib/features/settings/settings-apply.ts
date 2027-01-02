import type { ProviderConfig, ProviderSettings } from '#lib/types.js';
import { resolveDefaultModelPair } from './schema.js';

export type RuntimeApplyAction = 'none' | 'reload' | 'restart' | 'gateway';

/**
 * The only saves whose runtime action is not decided by the diff alone.
 * - `setup-wizard`: first-run setup always starts a fresh sidecar.
 * - `memory-embedding-applied`: the memory API already switched embeddings, so
 *   mirroring that switch into the settings file needs no reload.
 */
export type SettingsApplyException = 'setup-wizard' | 'memory-embedding-applied';

const EXCEPTIONS: readonly SettingsApplyException[] = ['setup-wizard', 'memory-embedding-applied'];

export function parseSettingsApplyException(value: unknown): SettingsApplyException | undefined {
	if (value === undefined || value === null) return undefined;
	const match = EXCEPTIONS.find((exception) => exception === value);
	if (!match) throw new Error('Unknown settings apply exception');
	return match;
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

function withoutEmbeddingModel(
	before: ProviderConfig,
	after: ProviderConfig,
	model: string
): ProviderConfig {
	const dropAdded = (list: string[], previous: string[]) =>
		previous.includes(model) ? list : list.filter((id) => id !== model);
	const enabledModels = dropAdded(after.enabledModels, before.enabledModels);
	return {
		...after,
		enabled: after.enabled ? before.enabled : after.enabled,
		models: dropAdded(after.models, before.models),
		enabledModels,
		selectedModel: after.selectedModel === model ? before.selectedModel : after.selectedModel
	};
}

/** Returns `after` with the changes that mirror an applied embedding reverted. */
function withoutAppliedEmbedding(
	before: ProviderSettings,
	after: ProviderSettings
): ProviderSettings {
	const { providerId, model } = after.cometmind.memory.embedding;
	const providers = after.providers.map((provider) => {
		const previous = before.providers.find((candidate) => candidate.id === provider.id);
		return previous && model && provider.id === providerId
			? withoutEmbeddingModel(previous, provider, model)
			: provider;
	});
	const reverted: ProviderSettings = {
		...after,
		providers,
		cometmind: {
			...after.cometmind,
			memory: { ...after.cometmind.memory, embedding: before.cometmind.memory.embedding }
		}
	};
	// Enabling the embedding provider can make it the fallback default.
	const fallback = resolveDefaultModelPair(
		after.providers,
		before.defaultProviderId,
		before.defaultModelId
	);
	if (
		after.defaultProviderId === fallback.defaultProviderId &&
		after.defaultModelId === fallback.defaultModelId
	) {
		reverted.defaultProviderId = before.defaultProviderId;
		reverted.defaultModelId = before.defaultModelId;
	}
	return reverted;
}

export function settingsApplyAction(
	before: ProviderSettings,
	after: ProviderSettings,
	exception?: SettingsApplyException
): RuntimeApplyAction {
	switch (exception) {
		case 'setup-wizard':
			return 'restart';
		case 'memory-embedding-applied':
			return classifySettingsChange(before, withoutAppliedEmbedding(before, after));
		default:
			return classifySettingsChange(before, after);
	}
}
