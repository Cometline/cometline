import {
	cloneProvider,
	defaultSettings,
	normalizeSettings,
	validateSettings
} from '#lib/features/settings/schema.js';
import {
	desktopPart,
	desktopPatch,
	runtimePart,
	runtimePatch,
	type DesktopPatch,
	type DesktopSettings
} from '#lib/features/settings/settings-patch.js';
import type { InstantPreferences } from '#lib/features/settings/pending-settings.js';
import type { MemorySettings } from '#lib/client/cometmind.js';
import { lookupModelCatalog, putMemorySettings } from '#lib/client/cometmind.js';
import {
	fetchProviderModels,
	getRuntimeSettings,
	patchRuntimeSettings,
	type RuntimeApplyAction,
	type RuntimeReloadOutcome,
	type RuntimeSettings,
	type RuntimeSnapshot,
	type SettingsApplyException
} from '#lib/client/settings.js';
import { runStorageRetentionAndSyncSessions } from '#lib/retention/storage-retention-sync.js';
import { createPersonaRoster, isRosterLoaded, type PersonaSnapshot } from '#lib/personas/roster.js';
import { notifyPersonasChanged } from '#lib/personas/changes.js';
import { listPersonas, patchPersonaPreferences as patchPreferences } from '#lib/client/personas.js';
import type {
	PersonaPreferences,
	PersonaPreferenceChanges,
	ProviderConfig,
	ProviderSettings
} from '#lib/types.js';
import type { InputModality } from '#lib/model-modalities.js';
import { LOCAL_SETTINGS_KEY, readDesktopSettings, writeDesktopSettings } from './desktop-settings';
import { modelStore, type ModelLimitEntry } from './model.svelte';
import { connectionState } from './runtime.svelte';
import {
	fetchWithModelRetry,
	modelFetchEndpointKey,
	ModelFetchFailure
} from '#lib/features/settings/model-fetch-retry.js';

const RESTART_POLL_MS = 250;
const RESTART_ATTEMPTS = 80;

/** Waits until a restarting CometMind answers again. */
async function awaitRestart(): Promise<RuntimeSnapshot | null> {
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
	/** The document the draft started from. Only differences from it are sent. */
	base?: ProviderSettings;
}

export interface SaveSettingsResult {
	settings: ProviderSettings;
	action: RuntimeApplyAction;
	memory?: MemorySettings;
	reload?: RuntimeReloadOutcome | null;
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
	const initial = defaultSettings();
	let settings = $state<ProviderSettings>(initial);
	let isLoading = $state(false);
	let isSaving = $state(false);
	let modelFetches = $state<Record<string, ModelFetchRecord>>({});
	let error = $state('');

	let roster: PersonaSnapshot = initial.app.personas;

	let runtime: Partial<RuntimeSettings> = runtimePart(initial);
	let desktop: DesktopSettings = desktopPart(initial);
	/** The revision of `runtime`. Empty until CometMind has answered. */
	let revision = '';
	let runtimeLoaded = $state(false);

	function install() {
		settings = normalizeSettings({
			...runtime,
			...desktop,
			app: { ...desktop.app, personas: roster }
		});
		modelStore.setProviders(
			settings.providers,
			settings.defaultProviderId,
			settings.defaultModelId,
			settings.app.personas.preferences
		);
		void refreshModelLimits(settings.providers);
	}

	/** Installs a roster unless a newer one already arrived. */
	function installRoster(next: PersonaSnapshot, force = false) {
		if (!force && next.revision < roster.revision) return;
		roster = next;
		install();
	}

	async function refreshPersonas(force = false): Promise<void> {
		installRoster(await listPersonas(), force);
		notifyPersonasChanged();
		void importLegacyModels();
	}

	async function patchPersonaPreferences(
		id: string,
		changes: PersonaPreferenceChanges,
		expected?: PersonaPreferenceChanges
	): Promise<void> {
		installRoster(
			await patchPreferences(id, $state.snapshot(changes), {
				expected: expected ? $state.snapshot(expected) : undefined
			})
		);
	}

	function compose(next: DesktopSettings): ProviderSettings {
		return normalizeSettings({
			...runtime,
			...next,
			app: { ...next.app, personas: roster }
		});
	}

	/** Remembers which space this client has open. Apply the result to show it. */
	async function selectSpace(id: string): Promise<ProviderSettings> {
		if (!createPersonaRoster(roster).findSpace(id)) throw new Error('Space no longer exists.');
		return compose(await writeDesktopSettings({ app: { personaId: id } }));
	}

	// A change during an import restarts the scan from the current roster.
	let importing = false;
	let rescan = false;

	async function importLegacyModels() {
		if (!isRosterLoaded(roster) || typeof localStorage === 'undefined') return;
		if (importing) {
			rescan = true;
			return;
		}
		importing = true;
		try {
			do {
				rescan = false;
				for (const { id } of roster.members) {
					const key = 'cometline:default-model:' + id;
					const importKey = localStorage.getItem(key);
					if (!importKey) continue;
					const pref = roster.preferences?.[id];
					if (pref?.defaultModel) continue;
					const defaultModel = legacyModel(settings.providers, importKey);
					if (
						pref?.modelImported &&
						(!defaultModel || pref.legacyModelId !== importKey)
					) {
						continue;
					}

					installRoster(await patchPreferences(id, { defaultModel }, { importKey }));
					const confirmed = roster.preferences?.[id];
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

	/** Shows a whole document without saving it. */
	function apply(next: ProviderSettings) {
		const carried = next.app?.personas;
		if (isRosterLoaded(carried) && carried.revision >= roster.revision) roster = carried;
		runtime = runtimePart(next);
		desktop = desktopPart(next);
		install();
		if (typeof window !== 'undefined') {
			void importLegacyModels();
		}
	}

	/** Shows client preferences another window saved. */
	function applyDesktop(next: DesktopSettings) {
		desktop = next;
		install();
	}

	function adopt(next: RuntimeSnapshot) {
		runtime = next.settings;
		revision = next.revision;
		runtimeLoaded = true;
	}

	/** Reloads runtime settings unless `known` is the revision already shown. */
	async function refreshRuntime(known?: string): Promise<void> {
		if (known && known === revision) return;
		let next: RuntimeSnapshot;
		let before: string;
		// Read again when a save finished meanwhile, so an older reply cannot win.
		do {
			before = revision;
			next = await getRuntimeSettings();
		} while (revision !== before);
		if (next.revision === revision) return;
		adopt(next);
		apply(compose(desktop));
	}

	async function load() {
		isLoading = true;
		error = '';
		try {
			// The runtime may still be starting; the layout retries once it is ready.
			const remote = Promise.all([
				getRuntimeSettings().then(adopt, () => {}),
				listPersonas().then(
					(next) => {
						if (next.revision >= roster.revision) roster = next;
					},
					() => {}
				)
			]);
			desktop = await readDesktopSettings();
			await remote;
			apply(compose(desktop));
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
			const fetched = await fetchWithModelRetry(
				() => fetchProviderModels(cloneProvider(provider)),
				{ onAttempt: (attempt) => setModelFetch(provider.id, { attempt, failure: null }) }
			);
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
			const next = validateSettings(normalizeSettings(draft));
			const base = normalizeSettings(options.base ?? settings);
			const patch = runtimePatch(base, next);
			if (!revision && (Object.keys(patch).length > 0 || options.exception)) {
				throw new Error('CometMind settings have not loaded yet. Try again in a moment.');
			}
			let action: RuntimeApplyAction = 'none';
			let reload: RuntimeReloadOutcome | null = null;
			if (Object.keys(patch).length > 0 || options.exception) {
				const result = await patchRuntimeSettings(patch, options.exception);
				adopt(result);
				action = result.action;
				reload = result.reload;
			}
			const local = desktopPatch(base, next);
			if (Object.keys(local).length > 0) desktop = await writeDesktopSettings(local);
			if (reload?.action === 'restart' || reload?.action === 'restart-fallback') {
				connectionState.reconnect();
				const back = await awaitRestart();
				if (back) adopt(back);
				reload = { ...reload, healthy: back !== null };
				void connectionState.check();
			}
			const memory = options.memory ? await putMemorySettings(options.memory) : undefined;
			if (connectionState.status === 'ready') {
				await runStorageRetentionAndSyncSessions();
			}
			apply(compose(desktop));
			return {
				settings: $state.snapshot(settings) as ProviderSettings,
				action,
				memory,
				reload
			};
		} catch (err) {
			install();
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
		const patch: DesktopPatch = {};
		if (Object.keys(changedApp).length > 0) patch.app = changedApp;
		if (shortcuts && differs(next.shortcuts, previous.shortcuts)) {
			patch.shortcuts = next.shortcuts;
		}
		if (!patch.app && !patch.shortcuts) return;
		error = '';
		desktop = desktopPart(next);
		install();
		try {
			applyDesktop(await writeDesktopSettings(patch));
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to save preference';
			throw err;
		}
	}

	return {
		get settings() {
			return settings;
		},
		/** Whether CometMind has served its settings. */
		get runtimeLoaded() {
			return runtimeLoaded;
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
		compose,
		refreshRuntime,
		refreshPersonas,
		selectSpace,
		patchPersonaPreferences,
		load,
		refreshModelLimits: () => refreshModelLimits(settings.providers),
		fetchModelsFor,
		save,
		savePreferences
	};
}

export const settingsStore = createSettingsStore();
