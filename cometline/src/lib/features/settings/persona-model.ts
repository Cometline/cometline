import type { ModelOption } from '#lib/stores/model.svelte.js';
import type { PersonaPreferences } from '#lib/types.js';

export function modelLabel(option: ModelOption) {
	return `${option.providerName || option.providerId} / ${option.label || option.modelId}`;
}

export function selectedOverride(preferences: PersonaPreferences, options: ModelOption[]) {
	const model = preferences.defaultModel;
	if (!model) return undefined;
	return options.find(
		(option) => option.providerId === model.providerId && option.modelId === model.modelId
	);
}

export function overrideLabel(preferences: PersonaPreferences) {
	const model = preferences.defaultModel;
	return model ? `${model.providerId} / ${model.modelId}` : preferences.legacyModelId;
}

export function modelSummary(
	preferences: PersonaPreferences,
	options: ModelOption[],
	effective: ModelOption | null
) {
	const label = effective ? modelLabel(effective) : 'No model available';
	const requested = overrideLabel(preferences);
	if (!requested) return `Global default · ${label}`;
	if (!selectedOverride(preferences, options))
		return `Override · ${requested} (unavailable) · Fallback: ${label}`;
	return `Override · ${label}`;
}
