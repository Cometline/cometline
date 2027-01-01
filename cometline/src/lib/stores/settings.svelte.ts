import {
	cloneProvider,
	defaultSettings,
	normalizeSettings,
	parseAndNormalizeSettings
} from '#lib/features/settings/schema.js';
import type { RuntimeApplyAction } from '#lib/features/settings/settings-save.js';
import type { MemorySettings } from '#lib/client/cometmind.js';
import { lookupModelCatalog } from '#lib/client/cometmind.js';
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
import { persistSettings } from '#lib/features/settings/persist.js';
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

function writeLocalSettings(settings: ProviderSettings) {
	localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(settings));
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
		options: {
			runtimeAction?: RuntimeApplyAction;
			restartCometMind?: boolean;
			memory?: MemorySettings;
		} = {}
	) {
		isSaving = true;
		error = '';
		try {
			const result = await persistSettings(draft, options);
			apply(result.settings);
			return result;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to save settings';
			throw err;
		} finally {
			isSaving = false;
		}
	}

	async function markIntroSeen() {
		if (settings.app.hasSeenIntro) return;
		const next: ProviderSettings = {
			...settings,
			app: { ...settings.app, hasSeenIntro: true }
		};
		await save(next, { restartCometMind: false });
	}

	async function markSetupComplete() {
		if (settings.app.hasCompletedSetup) return;
		const next: ProviderSettings = {
			...settings,
			app: { ...settings.app, hasCompletedSetup: true }
		};
		await save(next, { restartCometMind: false });
	}

	async function markSetupDismissed() {
		if (settings.app.hasDismissedSetupWizard) return;
		const next: ProviderSettings = {
			...settings,
			app: { ...settings.app, hasDismissedSetupWizard: true }
		};
		await save(next, { restartCometMind: false });
	}

	async function saveWorkspacePanelLayout(width: number, ratio: number) {
		const nextWidth = Math.max(0, Math.floor(width));
		const normalized = normalizeSettings({
			...settings,
			app: { ...settings.app, workspacePanelWidth: nextWidth, workspacePanelRatio: ratio }
		});
		if (
			settings.app.workspacePanelWidth === normalized.app.workspacePanelWidth &&
			settings.app.workspacePanelRatio === normalized.app.workspacePanelRatio
		) {
			return;
		}
		error = '';
		try {
			if (window.electronAPI?.saveProviderSettings) {
				const result = await window.electronAPI.saveProviderSettings(normalized, {
					restartCometMind: false
				});
				apply(result.settings);
				return;
			}
			writeLocalSettings(normalized);
			apply(normalized);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to save panel width';
			throw err;
		}
	}

	async function saveShortcuts(shortcuts: ProviderSettings['shortcuts']) {
		error = '';
		try {
			const normalized = normalizeSettings({ ...settings, shortcuts });
			if (window.electronAPI?.saveProviderSettings) {
				const result = await window.electronAPI.saveProviderSettings(normalized, {
					restartCometMind: false
				});
				apply(result.settings);
				return;
			}
			writeLocalSettings(normalized);
			apply(normalized);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to save shortcuts';
			throw err;
		}
	}

	async function saveConfirmCloseOnCmdW(enabled: boolean) {
		if (settings.app.confirmCloseOnCmdW === enabled) return;
		error = '';
		const normalized = normalizeSettings({
			...settings,
			app: { ...settings.app, confirmCloseOnCmdW: enabled }
		});
		// Apply immediately so Always close / Don't ask again feel instant.
		apply(normalized);
		try {
			if (window.electronAPI?.saveProviderSettings) {
				const result = await window.electronAPI.saveProviderSettings(normalized, {
					restartCometMind: false
				});
				apply(result.settings);
				return;
			}
			writeLocalSettings(normalized);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to save close preference';
			throw err;
		}
	}

	async function saveConfirmBeforeDeletingChats(enabled: boolean) {
		if (settings.app.confirmBeforeDeletingChats === enabled) return;
		error = '';
		const normalized = normalizeSettings({
			...settings,
			app: { ...settings.app, confirmBeforeDeletingChats: enabled }
		});
		// Apply immediately so Don't ask again feels instant.
		apply(normalized);
		try {
			if (window.electronAPI?.saveProviderSettings) {
				const result = await window.electronAPI.saveProviderSettings(normalized, {
					restartCometMind: false
				});
				apply(result.settings);
				return;
			}
			writeLocalSettings(normalized);
		} catch (err) {
			error =
				err instanceof Error
					? err.message
					: 'Failed to save delete confirmation preference';
			throw err;
		}
	}

	async function saveConfirmBeforeDeletingMedia(enabled: boolean) {
		if (settings.app.confirmBeforeDeletingMedia === enabled) return;
		error = '';
		const normalized = normalizeSettings({
			...settings,
			app: { ...settings.app, confirmBeforeDeletingMedia: enabled }
		});
		apply(normalized);
		try {
			if (window.electronAPI?.saveProviderSettings) {
				const result = await window.electronAPI.saveProviderSettings(normalized, {
					restartCometMind: false
				});
				apply(result.settings);
				return;
			}
			writeLocalSettings(normalized);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to save media delete preference';
			throw err;
		}
	}

	async function saveFileSearchSource(source: 'wiki' | 'workspace' | 'content') {
		const next = source === 'workspace' || source === 'content' ? source : 'wiki';
		if (settings.app.fileSearchSource === next) return;
		error = '';
		const normalized = normalizeSettings({
			...settings,
			app: { ...settings.app, fileSearchSource: next }
		});
		apply(normalized);
		try {
			if (window.electronAPI?.saveProviderSettings) {
				const result = await window.electronAPI.saveProviderSettings(normalized, {
					restartCometMind: false
				});
				apply(result.settings);
				return;
			}
			writeLocalSettings(normalized);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to save file search preference';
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
		markIntroSeen,
		markSetupComplete,
		markSetupDismissed,
		saveShortcuts,
		saveConfirmCloseOnCmdW,
		saveConfirmBeforeDeletingChats,
		saveConfirmBeforeDeletingMedia,
		saveFileSearchSource,
		saveWorkspacePanelLayout
	};
}

export const settingsStore = createSettingsStore();
