import type { ProviderConfig } from '#lib/types.js';
import type { SettingsSection } from './settings-controller.svelte';

export function filterProviderModels(
	provider: ProviderConfig | undefined,
	search: string
): string[] {
	if (!provider) return [];
	const query = search.trim().toLowerCase();
	if (!query) return provider.models;
	return provider.models.filter((model) => model.toLowerCase().includes(query));
}

export function countEnabledProviders(providers: ProviderConfig[]): number {
	return providers.filter((provider) => provider.enabled).length;
}

export function countEnabledModels(providers: ProviderConfig[]): number {
	return providers.reduce(
		(total, provider) => total + (provider.enabled ? provider.enabledModels.length : 0),
		0
	);
}

export function modelsSectionWarningText(
	activeSection: SettingsSection,
	hasPendingChanges: boolean,
	enabledModelCount: number
): string {
	return activeSection === 'models' && hasPendingChanges && enabledModelCount === 0
		? 'Enable at least one model to send messages.'
		: '';
}

export function withManualModel(
	provider: ProviderConfig,
	rawModel: string
): Pick<ProviderConfig, 'enabled' | 'models' | 'enabledModels' | 'manualModels'> | undefined {
	const model = rawModel.trim();
	if (!model) return undefined;
	return {
		enabled: true,
		models: provider.models.includes(model) ? provider.models : [...provider.models, model],
		enabledModels: provider.enabledModels.includes(model)
			? provider.enabledModels
			: [...provider.enabledModels, model],
		manualModels: provider.manualModels?.includes(model)
			? provider.manualModels
			: [...(provider.manualModels ?? []), model]
	};
}

export function withoutManualModel(
	provider: ProviderConfig,
	model: string
): Pick<ProviderConfig, 'models' | 'enabledModels' | 'manualModels' | 'selectedModel'> | undefined {
	if (!provider.manualModels?.includes(model)) return undefined;
	const enabledModels = provider.enabledModels.filter((enabled) => enabled !== model);
	return {
		models: provider.models.filter((candidate) => candidate !== model),
		enabledModels,
		manualModels: provider.manualModels.filter((manual) => manual !== model),
		selectedModel: enabledModels[0] ?? ''
	};
}

/**
 * Builds the provider's model list from a fetch result and the provider as it is now.
 * Fetched models that disappear from the provider's list are dropped; manual ones stay,
 * enabled or not.
 */
export function mergeFetchedModels(
	provider: ProviderConfig,
	fetched: string[]
): Pick<ProviderConfig, 'models' | 'enabledModels' | 'selectedModel'> {
	const models = [
		...fetched,
		...(provider.manualModels ?? []).filter((manual) => !fetched.includes(manual))
	];
	const enabledModels = provider.enabledModels.filter((model) => models.includes(model));
	return {
		models,
		enabledModels,
		selectedModel:
			enabledModels[0] ??
			(models.includes(provider.selectedModel) ? provider.selectedModel : '')
	};
}
