import type { MemorySettings } from '#lib/client/cometmind.js';
import { findProviderForSaved } from '#lib/embedding-models.js';
import { cloneProvider, resolveDefaultModelPair } from '#lib/features/settings/schema.js';
import type { ProviderSettings } from '#lib/types.js';

/** Deep copy that also accepts reactive proxies, which structuredClone rejects. */
function clonePlain<T>(value: T): T {
	if (Array.isArray(value)) return value.map(clonePlain) as T;
	if (value && typeof value === 'object') {
		return Object.fromEntries(
			Object.entries(value).map(([key, inner]) => [key, clonePlain(inner)])
		) as T;
	}
	return value;
}

export function cloneSettings(settings: ProviderSettings): ProviderSettings {
	return clonePlain(settings);
}

export function providerPayloadFromDraft(draft: ProviderSettings): ProviderSettings {
	const payload = cloneSettings(draft);
	return {
		...payload,
		...resolveDefaultModelPair(
			payload.providers,
			payload.defaultProviderId,
			payload.defaultModelId
		)
	};
}

export function applyMemorySettingsToDraft(
	draft: ProviderSettings,
	memory: Partial<MemorySettings>
): ProviderSettings {
	const embedding: Partial<MemorySettings['embedding']> = memory.embedding ?? {};
	let providerId = String(embedding.provider_id ?? '').trim();
	const model = String(embedding.model ?? '').trim();
	if (model) {
		const matched = findProviderForSaved(draft.providers, {
			providerId,
			provider: String(embedding.provider ?? '').trim(),
			model,
			baseURL: String(embedding.base_url ?? '').trim(),
			apiKey: String(embedding.api_key ?? '').trim()
		});
		if (matched) providerId = matched.id;
	}
	let nextProviders = draft.providers.map(cloneProvider);
	if (providerId && model) {
		nextProviders = nextProviders.map((provider) => {
			if (provider.id !== providerId) return provider;
			const enabledModels = provider.enabledModels.includes(model)
				? provider.enabledModels
				: [...provider.enabledModels, model];
			const models = provider.models.includes(model)
				? provider.models
				: [...provider.models, model];
			return { ...provider, enabled: true, models, enabledModels };
		});
	}
	return {
		...draft,
		providers: nextProviders,
		cometmind: {
			...draft.cometmind,
			memory: {
				...draft.cometmind.memory,
				enabled: memory.enabled ?? draft.cometmind.memory.enabled,
				autoExtract: memory.auto_extract ?? draft.cometmind.memory.autoExtract,
				autoRetrieve: memory.auto_retrieve ?? draft.cometmind.memory.autoRetrieve,
				maxRetrieved: memory.max_retrieved ?? draft.cometmind.memory.maxRetrieved,
				taskOutcomeLimit:
					memory.task_outcome_limit ?? draft.cometmind.memory.taskOutcomeLimit,
				similarityThreshold:
					memory.similarity_threshold ?? draft.cometmind.memory.similarityThreshold,
				extractionProviderId: draft.cometmind.memory.extractionProviderId,
				extractionModel: memory.extraction_model ?? draft.cometmind.memory.extractionModel,
				lifecycle: {
					decayHalfLifeDays:
						memory.lifecycle?.decay_half_life_days ??
						draft.cometmind.memory.lifecycle.decayHalfLifeDays,
					forgetThreshold:
						memory.lifecycle?.forget_threshold ??
						draft.cometmind.memory.lifecycle.forgetThreshold,
					usageBoostFactor:
						memory.lifecycle?.usage_boost_factor ??
						draft.cometmind.memory.lifecycle.usageBoostFactor,
					maxUsageBoost:
						memory.lifecycle?.max_usage_boost ??
						draft.cometmind.memory.lifecycle.maxUsageBoost,
					maxMemories:
						memory.lifecycle?.max_memories ??
						draft.cometmind.memory.lifecycle.maxMemories,
					compactionTargetRatio:
						memory.lifecycle?.compaction_target_ratio ??
						draft.cometmind.memory.lifecycle.compactionTargetRatio,
					compactionOnExtract:
						memory.lifecycle?.compaction_on_extract ??
						draft.cometmind.memory.lifecycle.compactionOnExtract
				},
				embedding: {
					providerId: providerId || (embedding.provider_id ?? ''),
					provider: embedding.provider ?? '',
					model: embedding.model ?? '',
					baseURL: embedding.base_url ?? '',
					apiKey: embedding.api_key ?? ''
				}
			}
		}
	};
}
