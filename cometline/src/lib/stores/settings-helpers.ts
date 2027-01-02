import { lookupModelCatalog } from '#lib/client/cometmind.js';
import { getRuntimeSettings, type RuntimeSnapshot } from '#lib/client/settings.js';
import type { InputModality } from '#lib/model-modalities.js';
import type { PersonaPreferences, ProviderConfig } from '#lib/types.js';
import { LOCAL_SETTINGS_KEY } from './desktop-settings';
import { modelStore, type ModelLimitEntry } from './model.svelte';

export const RESTART_POLL_MS = 250;
const RESTART_ATTEMPTS = 80;

/** Waits until a restarting CometMind answers again. */
export async function awaitRestart(): Promise<RuntimeSnapshot | null> {
	for (let i = 0; i < RESTART_ATTEMPTS; i++) {
		await new Promise((resolve) => setTimeout(resolve, i === 0 ? 600 : RESTART_POLL_MS));
		try {
			return await getRuntimeSettings();
		} catch {
			/* still restarting */
		}
	}
	return null;
}

export function toLimitEntry(
	providerId: string,
	entry: {
		model_id: string;
		context: number;
		output: number;
		limit_source: 'catalog' | 'fallback';
		vision: boolean;
		vision_known: boolean;
		input_modalities?: Array<'text' | 'image' | 'video' | 'audio' | 'pdf'>;
		reasoning_effort_options?: Array<string>;
	}
): ModelLimitEntry {
	return {
		providerId,
		modelId: entry.model_id,
		context: entry.context,
		output: entry.output,
		limitSource: entry.limit_source,
		vision: entry.vision,
		visionKnown: entry.vision_known,
		inputModalities: (entry.input_modalities ?? []) as InputModality[],
		reasoningEffortOptions: entry.reasoning_effort_options ?? []
	};
}

export async function refreshModelLimits(providers: ProviderConfig[]) {
	try {
		const batches = await Promise.all(
			providers.map(async (provider) => {
				const modelIds = provider.models.filter((id) => id.trim());
				if (modelIds.length === 0) return [] as ModelLimitEntry[];
				try {
					const looked = await lookupModelCatalog({
						method: provider.method,
						providerId: provider.id,
						modelIds
					});
					return looked.map((entry) => toLimitEntry(provider.id, entry));
				} catch {
					return [] as ModelLimitEntry[];
				}
			})
		);
		const entries = batches.flat();
		if (entries.length > 0) {
			modelStore.applyLimits(entries);
		}
	} catch {
		/* ignore */
	}
	/* ignore */
}

export function readHasSeenIntroSync(): boolean {
	try {
		const raw = localStorage.getItem(LOCAL_SETTINGS_KEY);
		if (!raw) return false;
		const parsed = JSON.parse(raw) as { app?: { hasSeenIntro?: unknown } };
		return parsed?.app?.hasSeenIntro === true;
	} catch {
		return false;
	}
}

export function readHasDismissedSetupWizardSync(): boolean {
	try {
		const raw = localStorage.getItem(LOCAL_SETTINGS_KEY);
		if (!raw) return false;
		const parsed = JSON.parse(raw) as { app?: { hasDismissedSetupWizard?: unknown } };
		return parsed?.app?.hasDismissedSetupWizard === true;
	} catch {
		return false;
	}
}

export function legacyModel(providers: ProviderConfig[], key: string) {
	// Both halves can contain colons. An ambiguous key is not safe to migrate.
	let match: PersonaPreferences['defaultModel'] | null = null;
	for (const provider of providers) {
		for (const modelId of new Set(provider.models)) {
			if (`${provider.id}:${modelId}` !== key) continue;
			if (match) return null;
			match = { providerId: provider.id, modelId };
		}
	}
	return match;
}
