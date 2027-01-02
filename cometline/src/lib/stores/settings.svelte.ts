import {
	cloneProvider,
	defaultSettings,
	normalizeSettings,
	parseAndNormalizeSettings,
	validateSettings
} from '#lib/features/settings/schema.js';
import {
	settingsApplyAction,
	type RuntimeApplyAction,
	type SettingsApplyException,
	type SettingsPatch
} from '#lib/features/settings/settings-apply.js';
import type { InstantPreferences } from '#lib/features/settings/pending-settings.js';
import type { RuntimeReloadOutcome } from '#lib/electron-api.js';
import type { MemorySettings } from '#lib/client/cometmind.js';
import { lookupModelCatalog, putMemorySettings } from '#lib/client/cometmind.js';
import { runStorageRetentionAndSyncSessions } from '#lib/retention/storage-retention-sync.js';
import { DEFAULT_PERSONA_ID } from '#lib/personas/builtins.js';
import type {
	PersonaPreferences,
	PersonaPreferenceChanges,
	FetchProviderModelsResult,
	ProviderConfig,
	ProviderSettings
} from '#lib/types.js';
import type { InputModality } from '#lib/model-modalities.js';
import { modelStore, type ModelLimitEntry } from './model.svelte';
import { connectionState } from './runtime.svelte';
import {
	fetchWithModelRetry,
	modelFetchEndpointKey,
	ModelFetchFailure
} from '#lib/features/settings/model-fetch-retry.js';

const LOCAL_SETTINGS_KEY = 'cometline-settings';

function toLimitEntry(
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

async function refreshModelLimits(providers: ProviderConfig[]) {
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

function readLocalSettings(): ProviderSettings {
	try {
		const raw = localStorage.getItem(LOCAL_SETTINGS_KEY);
		if (!raw) return defaultSettings();
		return parseAndNormalizeSettings(JSON.parse(raw) as Partial<ProviderSettings>);
	} catch {
		return defaultSettings();
	}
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

export interface SaveSettingsOptions {
	memory?: MemorySettings;
	exception?: SettingsApplyException;
}

export interface SaveSettingsResult {
	settings: ProviderSettings;
	action: RuntimeApplyAction;
	memory?: MemorySettings;
	reload?: RuntimeReloadOutcome | null;
}

/** The writer merges `patch` into what is stored and decides how the runtime applies it. */
async function writeSettings(
	current: ProviderSettings,
	patch: SettingsPatch,
	exception?: SettingsApplyException
): Promise<SaveSettingsResult> {
	if (window.electronAPI?.saveProviderSettings) {
		return window.electronAPI.saveProviderSettings(patch, exception);
	}
	const stored = localStorage.getItem(LOCAL_SETTINGS_KEY) ? readLocalSettings() : current;
	const next = validateSettings(
		normalizeSettings({ ...stored, ...patch, app: { ...stored.app, ...patch.app } })
	);
	localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(next));
	return { settings: next, action: settingsApplyAction(stored, next, exception) };
}

export interface ModelFetchStatus {
	fetching: boolean;
	attempt: number;
	failure: { message: string; attempts: number } | null;
}

interface ModelFetchRecord {
	attempt: number;
	failure: { message: string; attempts: number; endpoint: string } | null;
}

function legacyModel(providers: ProviderConfig[], key: string) {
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

function createSettingsStore() {
	let settings = $state<ProviderSettings>(defaultSettings());
	let isLoading = $state(false);
	let isSaving = $state(false);
	let modelFetches = $state<Record<string, ModelFetchRecord>>({});
	let error = $state('');

	function install(next: ProviderSettings) {
		settings = normalizeSettings(next);
		modelStore.setProviders(
			settings.providers,
			settings.defaultProviderId,
			settings.defaultModelId,
			settings.app.personas.preferences
		);
		void refreshModelLimits(settings.providers);
	}

	async function patchPersonaPreferences(
		id: string,
		changes: PersonaPreferenceChanges,
		expected?: PersonaPreferenceChanges
	): Promise<void> {
		const before = settings;
		if (!window.electronAPI?.patchPersonaPreferences) {
			throw new Error('Persona preferences unavailable');
		}
		const saved = await window.electronAPI.patchPersonaPreferences(
			$state.snapshot({ id, changes, ...(expected ? { expected } : {}) })
		);
		// A settings broadcast may already have installed this save or a newer one.
		if (settings === before) apply(saved);
	}

	// A broadcast during an import invalidates both the reply and the remaining roster.
	// Restart from current settings rather than racing two whole-document replies.
	let importing = false;
	let rescan = false;

	async function importLegacyModels() {
		const api = window.electronAPI;
		if (!api?.patchPersonaPreferences || typeof localStorage === 'undefined') return;
		if (importing) {
			rescan = true;
			return;
		}
		importing = true;
		try {
			do {
				rescan = false;
				const ids = new Set([
					DEFAULT_PERSONA_ID,
					...settings.app.personas.custom.map((row) => row.id)
				]);
				for (const id of ids) {
					const key = 'cometline:default-model:' + id;
					const importKey = localStorage.getItem(key);
					if (!importKey) continue;
					const before = settings;
					const pref = before.app.personas.preferences?.[id];
					if (pref?.defaultModel) continue;
					const defaultModel = legacyModel(before.providers, importKey);
					if (
						pref?.modelImported &&
						(!defaultModel || pref.legacyModelId !== importKey)
					) {
						continue;
					}

					const saved = await api.patchPersonaPreferences({
						id,
						changes: { defaultModel },
						importKey
					});
					if (settings === before) install(saved);
					const confirmed = settings.app.personas.preferences?.[id];
					if (
						defaultModel &&
						confirmed?.modelImported &&
						confirmed.defaultModel?.providerId === defaultModel.providerId &&
						confirmed.defaultModel.modelId === defaultModel.modelId &&
						localStorage.getItem(key) === importKey
					) {
						localStorage.removeItem(key);
					}
					if (rescan) break;
				}
			} while (rescan);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to import persona model';
		} finally {
			importing = false;
		}
	}

	function apply(next: ProviderSettings) {
		install(next);
		if (typeof window !== 'undefined') {
			void importLegacyModels();
		}
	}

	async function load() {
		isLoading = true;
		error = '';
		try {
			const next = (await window.electronAPI?.getProviderSettings?.()) ?? readLocalSettings();
			apply(next);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to load settings';
		} finally {
			isLoading = false;
		}
	}

	function setModelFetch(providerId: string, record: ModelFetchRecord) {
		modelFetches = { ...modelFetches, [providerId]: record };
	}

	function modelFetchStatus(
		provider: Pick<ProviderConfig, 'id' | 'baseURL' | 'apiKey'>
	): ModelFetchStatus {
		const record = modelFetches[provider.id];
		if (!record) return { fetching: false, attempt: 0, failure: null };
		const failure =
			record.failure && record.failure.endpoint === modelFetchEndpointKey(provider)
				? { message: record.failure.message, attempts: record.failure.attempts }
				: null;
		return { fetching: record.attempt > 0, attempt: record.attempt, failure };
	}

	/**
	 * Returns the provider's fetched model ids. The caller merges them into the provider as it
	 * is when the fetch ends, because the user can edit the provider during a long retry.
	 */
	async function fetchModelsFor(provider: ProviderConfig): Promise<string[]> {
		const endpoint = modelFetchEndpointKey(provider);
		let failure: ModelFetchRecord['failure'] = null;
		setModelFetch(provider.id, { attempt: 1, failure: null });
		try {
			const result = await fetchWithModelRetry(
				async () =>
					(await window.electronAPI?.fetchProviderModels?.(cloneProvider(provider))) ??
					({ models: [] } satisfies FetchProviderModelsResult),
				{ onAttempt: (attempt) => setModelFetch(provider.id, { attempt, failure: null }) }
			);
			const fetched = Array.isArray(result) ? result : result.models;
			const modelIds = [
				...fetched,
				...(provider.manualModels ?? []).filter((model) => !fetched.includes(model))
			];
			if (modelIds.length > 0) {
				try {
					const looked = await lookupModelCatalog({
						method: provider.method,
						providerId: provider.id,
						modelIds
					});
					modelStore.applyLimits(looked.map((entry) => toLimitEntry(provider.id, entry)));
				} catch {
					/* ignore */
				}
				/* ignore */
			}
			return fetched;
		} catch (err) {
			if (err instanceof ModelFetchFailure) {
				failure = { message: err.message, attempts: err.attempts, endpoint };
			}
			throw err;
		} finally {
			setModelFetch(provider.id, { attempt: 0, failure });
		}
	}

	async function save(
		draft: ProviderSettings,
		options: SaveSettingsOptions = {}
	): Promise<SaveSettingsResult> {
		isSaving = true;
		error = '';
		try {
			const {
				settings: saved,
				action,
				reload
			} = await writeSettings(
				settings,
				validateSettings(normalizeSettings(draft)),
				options.exception
			);
			const memory = options.memory ? await putMemorySettings(options.memory) : undefined;
			if (connectionState.status === 'ready') {
				await runStorageRetentionAndSyncSessions();
			}
			if (action === 'restart') connectionState.reconnect();
			apply(saved);
			return { settings: saved, action, memory, reload };
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to save settings';
			throw err;
		} finally {
			isSaving = false;
		}
	}

	/**
	 * Saves desktop preferences at once. Only the changed fields are written, so a
	 * stale copy here cannot revert runtime settings changed elsewhere.
	 */
	async function savePreferences(changes: InstantPreferences): Promise<void> {
		const { shortcuts, ...app } = changes;
		const previous = settings;
		const next = validateSettings(
			normalizeSettings({
				...previous,
				shortcuts: shortcuts ?? previous.shortcuts,
				app: { ...previous.app, ...app }
			})
		);
		const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
		const changedApp = Object.fromEntries(
			(Object.keys(app) as (keyof typeof app)[])
				.filter((key) => differs(next.app[key], previous.app[key]))
				.map((key) => [key, next.app[key]])
		);
		const patch: SettingsPatch = {};
		if (Object.keys(changedApp).length > 0) patch.app = changedApp;
		if (shortcuts && differs(next.shortcuts, previous.shortcuts)) {
			patch.shortcuts = next.shortcuts;
		}
		if (!patch.app && !patch.shortcuts) return;
		error = '';
		apply(next);
		try {
			const { settings: saved } = await writeSettings(previous, patch);
			apply(saved);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to save preference';
			throw err;
		}
	}

	return {
		get settings() {
			return settings;
		},
		get isLoading() {
			return isLoading;
		},
		get isSaving() {
			return isSaving;
		},
		get isFetchingModels() {
			return Object.values(modelFetches).some((record) => record.attempt > 0);
		},
		modelFetchStatus,
		get error() {
			return error;
		},
		apply,
		patchPersonaPreferences,
		load,
		refreshModelLimits: () => refreshModelLimits(settings.providers),
		fetchModelsFor,
		save,
		savePreferences
	};
}

export const settingsStore = createSettingsStore();
