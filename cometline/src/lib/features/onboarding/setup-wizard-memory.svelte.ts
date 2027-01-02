import {
	buildEmbeddingDropdownOptions,
	embeddingKeyForFields,
	embeddingOptionKey,
	mergeEmbeddingFields,
	savedEmbeddingFromApi,
	type SavedEmbeddingRef
} from '#lib/embedding-models.js';
import {
	defaultMemorySettings,
	getMemorySettings,
	type MemorySettings
} from '#lib/client/cometmind.js';
import type { ProviderConfig, ProviderSettings } from '#lib/types.js';
import { OLLAMA_DEFAULT_NATIVE_BASE } from '#lib/ollama/catalog.js';
import {
	cancelOllamaPull,
	checkOllamaHealth,
	onOllamaPullProgress,
	pullOllamaModel,
	type OllamaHealthResult,
	type OllamaPullProgress
} from '#lib/ollama/client.js';
import {
	embeddingCandidates,
	embeddingSelectionPayload,
	PRIVATE_MEMORY,
	PRIVATE_MEMORY_KEY,
	withPrivateMemoryModel
} from './setup-wizard';

export function createSetupWizardMemory(deps: {
	getDraft: () => ProviderSettings;
	setDraft: (draft: ProviderSettings) => void;
	getSelectedProviderIds: () => string[];
	patchProvider: (id: string, patch: Partial<ProviderConfig>) => void;
}) {
	let memorySettings = $state<MemorySettings | null>(null);
	let memoryLoading = $state(false);
	let memoryError = $state('');
	let selectedEmbeddingKey = $state('');
	let savedEmbedding = $state<SavedEmbeddingRef | undefined>();
	let ollamaHealth = $state<OllamaHealthResult | null>(null);
	let checkingOllama = $state(false);
	let pullingPrivateMemory = $state(false);
	let pullProgress = $state<OllamaPullProgress | null>(null);
	let privateMemoryInstalled = false;
	let ollamaWizardError = $state('');

	const embeddingOptions = $derived(
		buildEmbeddingDropdownOptions(
			embeddingCandidates(deps.getDraft().providers, deps.getSelectedProviderIds()),
			savedEmbedding,
			memorySettings?.embedding
		)
	);
	const availableEmbeddingOptions = $derived(
		embeddingOptions.filter(
			(option) =>
				(option.method !== 'ollama' || ollamaHealth?.ok) &&
				embeddingOptionKey(option) !== PRIVATE_MEMORY_KEY
		)
	);
	// Going back and dropping a provider also drops the embedding it offered.
	const activeKey = $derived(
		selectedEmbeddingKey === PRIVATE_MEMORY_KEY ||
			availableEmbeddingOptions.some((o) => embeddingOptionKey(o) === selectedEmbeddingKey)
			? selectedEmbeddingKey
			: ''
	);

	async function refreshOllamaHealth() {
		checkingOllama = true;
		ollamaWizardError = '';
		try {
			const ollamaProvider = deps
				.getDraft()
				.providers.find((provider) => provider.method === 'ollama');
			ollamaHealth = await checkOllamaHealth(
				ollamaProvider?.baseURL || OLLAMA_DEFAULT_NATIVE_BASE
			);
			if (ollamaHealth.ok && ollamaProvider) {
				deps.patchProvider(ollamaProvider.id, { baseURL: ollamaHealth.baseURL });
			} else if (!ollamaHealth.ok && selectedEmbeddingKey.startsWith('ollama:')) {
				selectedEmbeddingKey = '';
			}
		} catch (err) {
			ollamaWizardError = err instanceof Error ? err.message : String(err);
		} finally {
			checkingOllama = false;
		}
	}

	async function recommendPrivateMemory() {
		if (pullingPrivateMemory) return;
		if (privateMemoryInstalled) {
			selectedEmbeddingKey = PRIVATE_MEMORY_KEY;
			return;
		}
		pullingPrivateMemory = true;
		pullProgress = { model: PRIVATE_MEMORY.pullName, status: 'starting' };
		ollamaWizardError = '';
		const stopProgress = onOllamaPullProgress((progress) => (pullProgress = progress));
		try {
			if (!ollamaHealth?.ok) {
				await refreshOllamaHealth();
			}
			if (!ollamaHealth?.ok) {
				throw new Error('Start Ollama first, then pull Private Memory.');
			}
			const result = await pullOllamaModel({
				baseURL: ollamaHealth.baseURL,
				catalogId: PRIVATE_MEMORY.id
			});
			const draft = deps.getDraft();
			deps.setDraft({
				...draft,
				providers: withPrivateMemoryModel(
					draft.providers,
					ollamaHealth?.baseURL,
					result.models.map((m) => m.name)
				)
			});
			privateMemoryInstalled = true;
			selectedEmbeddingKey = PRIVATE_MEMORY_KEY;
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			if (!/cancelled/i.test(message)) ollamaWizardError = message;
		} finally {
			stopProgress();
			pullingPrivateMemory = false;
			pullProgress = null;
		}
	}

	async function loadMemorySettings() {
		if (memoryLoading || (memorySettings && !memoryError)) return;
		memoryLoading = true;
		memoryError = '';
		try {
			const s = await getMemorySettings();
			memorySettings = s;
			savedEmbedding = savedEmbeddingFromApi(s.embedding);
			const savedKey = embeddingKeyForFields(
				deps.getDraft().providers,
				mergeEmbeddingFields(s.embedding, savedEmbedding),
				savedEmbedding
			);
			if (savedKey === PRIVATE_MEMORY_KEY) privateMemoryInstalled = true;
			selectedEmbeddingKey ||= savedKey;
			if (ollamaHealth && !ollamaHealth.ok && selectedEmbeddingKey.startsWith('ollama:')) {
				selectedEmbeddingKey = '';
			}
		} catch (err) {
			memoryError = err instanceof Error ? err.message : 'Failed to load memory settings';
			memorySettings = defaultMemorySettings();
		} finally {
			memoryLoading = false;
		}
	}

	function applyEmbeddingSelection(): MemorySettings | null {
		return embeddingSelectionPayload(
			memorySettings,
			activeKey,
			availableEmbeddingOptions,
			ollamaHealth?.baseURL || OLLAMA_DEFAULT_NATIVE_BASE
		);
	}

	return {
		get memoryLoading() {
			return memoryLoading;
		},
		get memoryError() {
			return memoryError;
		},
		get selectedEmbeddingKey() {
			return activeKey;
		},
		/** A saved embedding survives a skipped step, because skipping writes nothing. */
		get keptEmbedding() {
			return activeKey ? '' : (savedEmbedding?.model ?? '');
		},
		get ollamaHealth() {
			return ollamaHealth;
		},
		get checkingOllama() {
			return checkingOllama;
		},
		get pullingPrivateMemory() {
			return pullingPrivateMemory;
		},
		get pullProgress() {
			return pullProgress;
		},
		get ollamaWizardError() {
			return ollamaWizardError;
		},
		get availableEmbeddingOptions() {
			return availableEmbeddingOptions;
		},
		refreshOllamaHealth,
		recommendPrivateMemory,
		cancelPrivateMemory: () => void cancelOllamaPull(),
		loadMemorySettings,
		selectEmbedding(key: string) {
			if (key === PRIVATE_MEMORY_KEY) void recommendPrivateMemory();
			else selectedEmbeddingKey = key;
		},
		applyEmbeddingSelection
	};
}

export type SetupWizardMemory = ReturnType<typeof createSetupWizardMemory>;
