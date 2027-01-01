import { foreground } from './foreground.svelte.js';
import type { PersonaPreferences, ProviderConfig, ProviderMethod, Session } from '#lib/types.js';
import { isEmbeddingModelName } from '#lib/embedding-models.js';
import type { InputModality } from '#lib/model-modalities.js';

export type ModelLimitSource = 'catalog' | 'fallback';

export interface ModelOption {
	id: string;
	label: string;
	providerId: string;
	providerName: string;
	providerMethod: ProviderMethod;
	modelId: string;
	context?: number;
	output?: number;
	limitSource?: ModelLimitSource;
	vision?: boolean;
	visionKnown?: boolean;
	inputModalities?: InputModality[];
	reasoningEffortOptions?: string[];
}

export type ModelLimitEntry = {
	providerId: string;
	modelId: string;
	context: number;
	output: number;
	limitSource: ModelLimitSource;
	vision: boolean;
	visionKnown: boolean;
	inputModalities: InputModality[];
	reasoningEffortOptions: string[];
};

function labelForModel(modelID: string) {
	return modelID
		.split(/[_/]+/)
		.filter(Boolean)
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1).toUpperCase())
		.join(' ');
}

function limitFields(limit: ModelLimitEntry) {
	return {
		context: limit.context,
		output: limit.output,
		limitSource: limit.limitSource,
		vision: limit.vision,
		visionKnown: limit.visionKnown,
		inputModalities: limit.inputModalities,
		reasoningEffortOptions: limit.reasoningEffortOptions
	};
}

function optionsFromProvider(
	provider: ProviderConfig,
	limitsByKey: Map<string, ModelLimitEntry>
): ModelOption[] {
	if (!provider.enabled) return [];
	return provider.enabledModels
		.filter((modelId) => !isEmbeddingModelName(modelId))
		.map((modelId) => {
			const limit = limitsByKey.get(`${provider.id}\0${modelId}`);
			return {
				id: `${provider.id}:${modelId}`,
				label: labelForModel(modelId),
				providerId: provider.id,
				providerName: provider.name || provider.id,
				providerMethod: provider.method,
				modelId,
				...(limit ? limitFields(limit) : {})
			};
		});
}

function createModelStore() {
	let options = $state<ModelOption[]>([]);
	let selected = $state<ModelOption | null>(null);
	let defaultProviderId = $state('');
	let defaultModelId = $state('');
	let limitsByKey = $state(new Map<string, ModelLimitEntry>());
	let preferences = $state<Record<string, PersonaPreferences>>({});

	function findModel(pair: PersonaPreferences['defaultModel']) {
		return (
			pair &&
			options.find((o) => o.providerId === pair.providerId && o.modelId === pair.modelId)
		);
	}

	function resolveDefault(id: string): ModelOption | null {
		return (
			findModel(preferences[id]?.defaultModel) ??
			findModel({ providerId: defaultProviderId, modelId: defaultModelId }) ??
			options[0] ??
			null
		);
	}

	const personaDefault = $derived(findModel(preferences[foreground.id]?.defaultModel) ?? null);
	const defaultOption = $derived(resolveDefault(foreground.id));

	function syncSelected() {
		if (selected) selected = findModel(selected) ?? selected;
	}

	function select(option: ModelOption) {
		selected = option;
	}

	function selectDefault() {
		selected = null;
	}

	function selectByProviderModel(providerId: string, modelId: string) {
		if (!modelId) {
			selected = options[0] ?? null;
			return;
		}
		const match = options.find(
			(option) => option.providerId === providerId && option.modelId === modelId
		);
		const limit = limitsByKey.get(`${providerId}\0${modelId}`);
		selected = match ?? {
			id: `${providerId}:${modelId}`,
			label: labelForModel(modelId),
			providerId,
			providerName: providerId,
			providerMethod: 'openai-compatible',
			modelId,
			...(limit ? limitFields(limit) : {})
		};
	}

	function selectFromSession(session: Session) {
		selectByProviderModel(session.provider_id, session.model_id);
	}

	function setProviders(
		providers: ProviderConfig[],
		nextDefaultProviderId?: string,
		nextDefaultModelId?: string,
		nextPreferences: Record<string, PersonaPreferences> = {}
	) {
		preferences = nextPreferences;
		defaultProviderId = nextDefaultProviderId ?? '';
		defaultModelId = nextDefaultModelId ?? '';
		options = providers.flatMap((provider) => optionsFromProvider(provider, limitsByKey));
		syncSelected();
	}

	function applyLimits(entries: ModelLimitEntry[]) {
		const next = new Map(limitsByKey);
		for (const entry of entries) {
			const providerId = entry.providerId.trim();
			const modelId = entry.modelId.trim();
			if (!providerId || !modelId) continue;
			next.set(`${providerId}\0${modelId}`, {
				providerId,
				modelId,
				context: entry.context,
				output: entry.output,
				limitSource: entry.limitSource,
				vision: entry.vision,
				visionKnown: entry.visionKnown,
				inputModalities: [...entry.inputModalities],
				reasoningEffortOptions: entry.reasoningEffortOptions
					? [...entry.reasoningEffortOptions]
					: []
			});
		}
		limitsByKey = next;
		options = options.map((option) => {
			const limit = limitsByKey.get(`${option.providerId}\0${option.modelId}`);
			if (!limit) return option;
			return { ...option, ...limitFields(limit) };
		});
		syncSelected();
	}

	function limitFor(providerId: string, modelId: string): ModelLimitEntry | null {
		return limitsByKey.get(`${providerId}\0${modelId}`) ?? null;
	}

	return {
		get options() {
			return options;
		},
		get selected() {
			return selected ?? defaultOption;
		},
		get personaDefault() {
			return personaDefault;
		},
		resolveDefault,
		select,
		selectDefault,
		selectByProviderModel,
		selectFromSession,
		setProviders,
		applyLimits,
		limitFor
	};
}

export const modelStore = createModelStore();
