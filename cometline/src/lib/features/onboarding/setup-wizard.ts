import type { MemorySettings } from '#lib/client/cometmind.js';
import {
	embeddingOptionKey,
	embeddingProviderForMethod,
	isEmbeddingModelName,
	type EmbeddingModelOption
} from '#lib/embedding-models.js';
import {
	buildModelOptions,
	type ModelEntry
} from '#lib/features/settings/model-roles-panel-options.js';
import { cloneProvider } from '#lib/features/settings/schema.js';
import { applyMemorySettingsToDraft } from '#lib/features/settings/settings-draft.js';
import { getOllamaCatalogEntry } from '#lib/ollama/catalog.js';
import type { FaceExpressionId } from '#lib/personas/face-token.js';
import type { ProviderConfig, ProviderMethod, ProviderSettings } from '#lib/types.js';

export type SetupWizardStep =
	| 'personas'
	| 'provider'
	| 'apikey'
	| 'model'
	| 'embedding'
	| 'connect'
	| 'done';

export const STEP_ORDER: SetupWizardStep[] = [
	'personas',
	'provider',
	'apikey',
	'model',
	'embedding',
	'connect',
	'done'
];

export const STEP_TITLES: Record<SetupWizardStep, string> = {
	personas: 'Meet your team',
	provider: 'Choose your providers',
	apikey: 'Connect your accounts',
	model: 'Pick your models',
	embedding: 'Set up memory',
	connect: 'Review and connect',
	done: "You're all set"
};

/** How the guide in the header looks on each step. */
export const STEP_EXPRESSIONS: Record<SetupWizardStep, FaceExpressionId> = {
	personas: 'wink',
	provider: 'curious',
	apikey: 'listen',
	model: 'focus',
	embedding: 'thinking',
	connect: 'keen',
	done: 'happy'
};

export const METHOD_LABELS: Record<ProviderMethod, string> = {
	openai: 'OpenAI',
	anthropic: 'Anthropic',
	'opencode-go': 'OpenCode Go',
	codex: 'ChatGPT Codex',
	xai: 'xAI Grok Subscription',
	ollama: 'Ollama Local',
	'openai-compatible': 'Advanced / Custom endpoint'
};

export const METHOD_HINTS: Record<ProviderMethod, string> = {
	openai: 'API key',
	anthropic: 'API key',
	'opencode-go': 'API key · many models',
	codex: 'Sign in with ChatGPT',
	xai: 'Sign in with Grok',
	ollama: 'Runs on this computer',
	'openai-compatible': 'Any OpenAI-compatible API'
};

export const API_KEY_PAGES: Partial<Record<ProviderMethod, string>> = {
	openai: 'https://platform.openai.com/api-keys',
	anthropic: 'https://platform.claude.com/keys/api-keys',
	'opencode-go': 'https://opencode.ai/auth'
};

const PERSONA_STYLES: Record<string, { style: string; jobHint: string }> = {
	orb: { style: 'Keeps track of your team and hands work to the right persona.', jobHint: '' },
	minako: {
		style: 'Warm, expressive, and quick to encourage you.',
		jobHint: 'e.g. Writing and brainstorming'
	},
	souma: {
		style: 'Steady, understated, and fond of dry humor.',
		jobHint: 'e.g. Code review and debugging'
	}
};

export function personaStyle(id: string) {
	return PERSONA_STYLES[id] ?? { style: '', jobHint: 'e.g. Research and notes' };
}

export const PRIVATE_MEMORY = getOllamaCatalogEntry('private-memory')!;
export const PRIVATE_MEMORY_KEY = `ollama:${PRIVATE_MEMORY.pullName}`;

type MemoryEmbedding = MemorySettings['embedding'];

export function providerLabel(provider: ProviderConfig): string {
	return provider.name || METHOD_LABELS[provider.method];
}

/** A provider enabled only for embeddings has no chat model to set up. */
function isEmbeddingOnly(provider: ProviderConfig) {
	return provider.enabledModels.length > 0 && chatModels(provider.enabledModels).length === 0;
}

export function initialSelectedProviderIds(providers: ProviderConfig[]): string[] {
	const enabled = providers
		.filter((provider) => provider.enabled && !isEmbeddingOnly(provider))
		.map((provider) => provider.id);
	if (enabled.length > 0) return enabled;
	const initial = providers.find((provider) => provider.id === 'openai') ?? providers[0];
	return initial ? [initial.id] : [];
}

export function initialDefaultProviderId(
	draftDefaultProviderId: string,
	selectedProviderIds: string[]
): string {
	if (selectedProviderIds.includes(draftDefaultProviderId)) return draftDefaultProviderId;
	return selectedProviderIds[0] ?? '';
}

export function chatModels(models: string[]): string[] {
	return models.filter((model) => !isEmbeddingModelName(model));
}

export function filterModels(models: string[], filter: string): string[] {
	const query = filter.trim().toLowerCase();
	if (!query) return models;
	return models.filter((model) => model.toLowerCase().includes(query));
}

export function toggleEnabledModel(
	provider: ProviderConfig,
	model: string
): Pick<ProviderConfig, 'enabledModels' | 'selectedModel'> {
	const enabledModels = provider.enabledModels.includes(model)
		? provider.enabledModels.filter((enabledModel) => enabledModel !== model)
		: [...provider.enabledModels, model];
	return {
		enabledModels,
		selectedModel: enabledModels.includes(provider.selectedModel)
			? provider.selectedModel
			: (enabledModels[0] ?? '')
	};
}

/** Every chat model the selected providers offer as the default. */
export function defaultModelOptions(selectedProviders: ProviderConfig[]): ModelEntry[] {
	return buildModelOptions(
		selectedProviders.map((provider) => ({
			...provider,
			name: providerLabel(provider),
			enabled: true
		}))
	);
}

/** The requested default when it is still enabled, else the first model that is. */
export function resolveDefaultModel(
	options: ModelEntry[],
	providerId: string,
	modelId: string
): ModelEntry | undefined {
	return (
		options.find((o) => o.providerId === providerId && o.modelId === modelId) ??
		options.find((o) => o.providerId === providerId) ??
		options[0]
	);
}

/** Why the user cannot leave this step yet, or '' when they can. */
export function stepBlocker(
	step: SetupWizardStep,
	selectedProviders: ProviderConfig[],
	isConnected: (provider: ProviderConfig) => boolean
): string {
	if (!['provider', 'apikey', 'model'].includes(step)) return '';
	if (selectedProviders.length === 0) return 'Choose at least one provider.';
	const names = (providers: ProviderConfig[]) =>
		new Intl.ListFormat('en').format(providers.map(providerLabel));
	if (step === 'apikey') {
		const missing = selectedProviders.filter((provider) => !isConnected(provider));
		return missing.length ? `Connect ${names(missing)} to continue.` : '';
	}
	if (step === 'model') {
		const missing = selectedProviders.filter(
			(provider) => chatModels(provider.enabledModels).length === 0
		);
		return missing.length ? `Pick a model for ${names(missing)}.` : '';
	}
	return '';
}

export function privateMemoryEmbedding(baseURL: string): MemoryEmbedding {
	return {
		provider_id: 'ollama',
		provider: 'ollama',
		model: PRIVATE_MEMORY.pullName,
		base_url: baseURL,
		api_key: ''
	};
}

export function withPrivateMemoryModel(
	providers: ProviderConfig[],
	baseURL: string | undefined,
	pulledModels: string[]
): ProviderConfig[] {
	return providers.map((p) =>
		p.id === 'ollama'
			? cloneProvider({
					...p,
					baseURL: baseURL || p.baseURL,
					models: Array.from(
						new Set([...p.models, ...pulledModels, PRIVATE_MEMORY.pullName])
					)
				})
			: p
	);
}

/** Offers every embedding model a selected provider lists, enabled or not. */
export function embeddingCandidates(
	providers: ProviderConfig[],
	selectedProviderIds: string[]
): ProviderConfig[] {
	return providers.map((provider) =>
		selectedProviderIds.includes(provider.id)
			? {
					...provider,
					enabled: true,
					enabledModels: Array.from(
						new Set([...provider.enabledModels, ...provider.models])
					)
				}
			: { ...provider, enabled: false }
	);
}

export function embeddingSelectionPayload(
	memorySettings: MemorySettings | null,
	selectedEmbeddingKey: string,
	options: EmbeddingModelOption[],
	privateMemoryBaseURL: string
): MemorySettings | null {
	if (!memorySettings) return null;
	if (!selectedEmbeddingKey) {
		return {
			...memorySettings,
			embedding: { provider_id: '', provider: '', model: '', base_url: '', api_key: '' }
		};
	}
	if (selectedEmbeddingKey === PRIVATE_MEMORY_KEY) {
		return {
			...memorySettings,
			embedding: privateMemoryEmbedding(privateMemoryBaseURL)
		};
	}
	const option = options.find((opt) => embeddingOptionKey(opt) === selectedEmbeddingKey);
	if (!option) return memorySettings;
	return {
		...memorySettings,
		embedding: {
			provider_id: option.providerId,
			provider: embeddingProviderForMethod(option.method),
			model: option.model,
			base_url: option.baseURL,
			api_key: option.apiKey
		}
	};
}

export function embeddingReviewLabel(
	selectedEmbeddingKey: string,
	options: EmbeddingModelOption[]
): string {
	if (selectedEmbeddingKey === PRIVATE_MEMORY_KEY) return `Local · ${PRIVATE_MEMORY.pullName}`;
	if (!selectedEmbeddingKey) return 'Skipped';
	return options.find((o) => embeddingOptionKey(o) === selectedEmbeddingKey)?.model ?? '—';
}

export function completedSetupSettings(
	draft: ProviderSettings,
	selectedProviderIds: string[],
	defaultModel: Pick<ModelEntry, 'providerId' | 'modelId'>,
	memory?: MemorySettings,
	keepEmbeddingProviders = false
): ProviderSettings {
	const next: ProviderSettings = {
		...draft,
		providers: draft.providers.map((p) => {
			const enabled = selectedProviderIds.includes(p.id);
			if (!enabled && keepEmbeddingProviders && p.enabled && isEmbeddingOnly(p))
				return cloneProvider(p);
			// Chat models lead, because the runtime treats the first one as primary.
			const enabledModels = enabled
				? [...chatModels(p.enabledModels), ...p.enabledModels.filter(isEmbeddingModelName)]
				: p.enabledModels;
			return cloneProvider({
				...p,
				enabled,
				enabledModels,
				selectedModel:
					p.id === defaultModel.providerId
						? defaultModel.modelId
						: enabled
							? (enabledModels[0] ?? '')
							: p.selectedModel
			});
		}),
		defaultProviderId: defaultModel.providerId,
		defaultModelId: defaultModel.modelId
	};
	return memory ? applyMemorySettingsToDraft(next, memory) : next;
}

const KEY_LABELS: Record<string, string> = {
	ArrowLeft: '←',
	ArrowRight: '→',
	ArrowUp: '↑',
	ArrowDown: '↓'
};

/** Shortens a formatted shortcut for a compact hint. */
export function compactShortcut(formatted: string): string {
	return formatted.replace(
		/(Arrow\w+|(?<=^|[ +])[a-z])$/,
		(key) => KEY_LABELS[key] ?? key.toUpperCase()
	);
}
