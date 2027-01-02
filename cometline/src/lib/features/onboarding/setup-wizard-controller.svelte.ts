import { settingsStore } from '#lib/stores/settings.svelte.js';
import { shellStore } from '#lib/stores/shell.svelte.js';
import { connectionState } from '#lib/stores/runtime.svelte.js';
import { cloneProvider } from '#lib/features/settings/schema.js';
import { modelFetchEndpointKey } from '#lib/features/settings/model-fetch-retry.js';
import { cloneSettings } from '#lib/features/settings/settings-draft.js';
import {
	mergeFetchedModels,
	withManualModel,
	withoutManualModel
} from '#lib/features/settings/settings-panel-models.js';
import { listOllamaModels } from '#lib/ollama/client.js';
import type { ProviderConfig, ProviderSettings } from '#lib/types.js';
import {
	chatModels,
	completedSetupSettings,
	defaultModelOptions,
	embeddingReviewLabel,
	filterModels,
	initialDefaultProviderId,
	initialSelectedProviderIds,
	resolveDefaultModel,
	STEP_ORDER,
	stepBlocker,
	toggleEnabledModel,
	type SetupWizardStep
} from './setup-wizard';
import { createSetupWizardAuth } from './setup-wizard-auth.svelte';
import { createSetupWizardMemory } from './setup-wizard-memory.svelte';
import { createSetupWizardPersonas } from './setup-wizard-personas.svelte';

const cloneCurrentSettings = () => cloneSettings(settingsStore.settings);

async function waitForReady(maxAttempts: number): Promise<boolean> {
	for (let i = 0; i < maxAttempts; i++) {
		if (connectionState.status === 'ready') return true;
		await new Promise((resolve) => setTimeout(resolve, 500));
	}
	return connectionState.status === 'ready';
}

export function createSetupWizardController() {
	// Draft built from current settings so the wizard edits don't leak if
	// the user cancels.
	const initialDraft = cloneCurrentSettings();
	let base = cloneCurrentSettings();
	const initialSelectedIds = initialSelectedProviderIds(initialDraft.providers);
	const initialDefaultId = initialDefaultProviderId(
		initialDraft.defaultProviderId,
		initialSelectedIds
	);
	const rerun = initialDraft.app.hasCompletedSetup;

	let step = $state<SetupWizardStep>(STEP_ORDER[0]);
	let saving = $state(false);
	let saveError = $state('');
	let connecting = $state(false);
	let modelFilter = $state('');
	let showApiKey = $state(false);

	let draft = $state<ProviderSettings>(initialDraft);
	let selectedProviderIds = $state<string[]>(initialSelectedIds);
	let defaultProviderId = $state(initialDefaultId);
	let defaultModelId = $state(initialDraft.defaultModelId);
	let activeProviderId = $state(initialDefaultId);
	const fetchedEndpoints: Record<string, string> = {};

	let screenCapturePreferred = $state(false);
	let screenCaptureStatus = $state('unknown');
	let screenCaptureBusy = $state(false);
	let openAtLogin = $state(initialDraft.app.openAtLogin);
	let preferenceNote = $state('');

	const auth = createSetupWizardAuth();
	const personas = createSetupWizardPersonas();
	const memory = createSetupWizardMemory({
		getDraft: () => draft,
		setDraft: (next) => (draft = next),
		getSelectedProviderIds: () => selectedProviderIds,
		patchProvider
	});

	const selectedProvider = $derived(draft.providers.find((p) => p.id === activeProviderId));
	const selectedProviders = $derived(
		draft.providers.filter((provider) => selectedProviderIds.includes(provider.id))
	);
	const modelOptions = $derived(defaultModelOptions(selectedProviders));
	const defaultModel = $derived(
		resolveDefaultModel(modelOptions, defaultProviderId, defaultModelId)
	);
	const filteredModels = $derived(
		selectedProvider ? filterModels(chatModels(selectedProvider.models), modelFilter) : []
	);
	const stepIndex = $derived(STEP_ORDER.indexOf(step));
	const blocker = $derived(
		step === 'personas' && personas.loading
			? 'Loading your team…'
			: step === 'embedding' && memory.pullingPrivateMemory
				? 'Wait for the download or cancel it.'
				: stepBlocker(step, selectedProviders, providerIsConnected)
	);
	const memoryLabel = $derived(
		memory.keptEmbedding
			? `Keep ${memory.keptEmbedding}`
			: embeddingReviewLabel(memory.selectedEmbeddingKey, memory.availableEmbeddingOptions)
	);

	function canFetchModels(provider: ProviderConfig) {
		if (settingsStore.modelFetchStatus(provider).fetching || !provider.baseURL.trim())
			return false;
		return (
			provider.method === 'codex' ||
			provider.method === 'opencode-go' ||
			provider.method === 'ollama' ||
			(provider.method === 'xai'
				? Boolean(auth.xaiAuthStatus?.authenticated)
				: provider.apiKey.trim().length > 0)
		);
	}

	async function refreshPreferences() {
		const api = window.electronAPI;
		const capture = await api?.getScreenCaptureAccess?.();
		if (capture) {
			screenCapturePreferred = Boolean(capture.preferred);
			screenCaptureStatus = capture.status ?? 'unknown';
		}
		const login = await api?.getOpenAtLogin?.();
		if (login) openAtLogin = Boolean(login.openAtLogin);
	}

	async function setWizardScreenCapture(enabled: boolean) {
		screenCaptureBusy = true;
		try {
			const result = await window.electronAPI?.setScreenCapturePreferred?.(enabled);
			if (result) {
				screenCapturePreferred = Boolean(result.preferred);
				screenCaptureStatus = result.status ?? 'unknown';
			}
		} finally {
			screenCaptureBusy = false;
		}
	}

	async function setOpenAtLogin(enabled: boolean) {
		const result = await window.electronAPI?.setOpenAtLogin?.(enabled);
		if (!result) return;
		openAtLogin = result.openAtLogin;
		preferenceNote = result.openedSettings
			? 'Approve Cometline in System Settings → Login Items.'
			: '';
	}

	async function changeWorkspace() {
		const selected = await window.electronAPI?.selectWorkspacePath?.();
		if (selected) shellStore.setDefaultWorkspacePath(selected);
	}

	function patchProvider(id: string, patch: Partial<ProviderConfig>) {
		draft = {
			...draft,
			providers: draft.providers.map((p) =>
				p.id === id ? cloneProvider({ ...p, ...patch }) : p
			)
		};
	}

	function toggleProvider(id: string) {
		if (selectedProviderIds.includes(id)) {
			selectedProviderIds = selectedProviderIds.filter((providerId) => providerId !== id);
			if (activeProviderId === id) activeProviderId = selectedProviderIds[0] ?? '';
			if (defaultProviderId === id) defaultProviderId = selectedProviderIds[0] ?? '';
			return;
		}
		selectedProviderIds = [...selectedProviderIds, id];
		if (!activeProviderId) activeProviderId = id;
		if (!defaultProviderId) defaultProviderId = id;
	}

	function showProvider(id: string) {
		activeProviderId = id;
		modelFilter = '';
		showApiKey = false;
	}

	function setDefaultModel(id: string) {
		const option = modelOptions.find((candidate) => candidate.id === id);
		if (!option) return;
		defaultProviderId = option.providerId;
		defaultModelId = option.modelId;
	}

	function providerIsConnected(provider: ProviderConfig) {
		if (provider.method === 'codex') return Boolean(auth.codexAuthStatus?.authenticated);
		if (provider.method === 'xai') return Boolean(auth.xaiAuthStatus?.authenticated);
		if (provider.method === 'ollama') return Boolean(memory.ollamaHealth?.ok);
		return provider.apiKey.trim().length > 0 && provider.baseURL.trim().length > 0;
	}

	function refreshConnections() {
		const uses = (method: ProviderConfig['method']) =>
			selectedProviders.some((provider) => provider.method === method);
		if (uses('codex')) void auth.refreshCodexAuthStatus();
		if (uses('xai')) void auth.refreshXaiAuthStatus();
		if (uses('ollama')) void memory.refreshOllamaHealth();
	}

	function enter(nextStep: SetupWizardStep) {
		step = nextStep;
		saveError = '';
		if (nextStep === 'apikey') {
			refreshConnections();
			const pending = selectedProviders.find((provider) => !providerIsConnected(provider));
			if (pending && selectedProvider && providerIsConnected(selectedProvider))
				showProvider(pending.id);
		}
		if (nextStep === 'model') {
			for (const provider of selectedProviders) {
				if (provider.method === 'ollama') void listLocalModels(provider.id);
				else if (fetchedEndpoints[provider.id] !== modelFetchEndpointKey(provider))
					void fetchModels(provider.id);
			}
		}
		if (nextStep === 'embedding') {
			void memory.loadMemorySettings();
			void memory.refreshOllamaHealth();
		}
	}

	function next() {
		if (blocker) return;
		const nextStep = STEP_ORDER[stepIndex + 1];
		if (nextStep && nextStep !== 'done') enter(nextStep);
	}

	function back() {
		if (stepIndex > 0 && step !== 'done' && !saving) enter(STEP_ORDER[stepIndex - 1]);
	}

	function goTo(target: SetupWizardStep) {
		if (STEP_ORDER.indexOf(target) < stepIndex && step !== 'done' && !saving) enter(target);
	}

	/** Sign-ins and system permissions finish outside the window. */
	function onWindowFocus() {
		if (step === 'apikey') refreshConnections();
		if (step === 'done') void refreshPreferences();
	}

	async function listLocalModels(id: string) {
		const find = () => draft.providers.find((p) => p.id === id);
		try {
			const listed = await listOllamaModels(find()?.baseURL || undefined);
			const current = find();
			if (!current) return;
			const models = listed.models.map(({ name }) => name);
			patchProvider(id, {
				models,
				enabledModels: current.enabledModels.filter((model) => models.includes(model))
			});
		} catch {
			// The download list below still works, and reports its own errors.
		}
	}

	async function fetchModels(id = activeProviderId) {
		const provider = draft.providers.find((p) => p.id === id);
		if (!provider || !canFetchModels(provider)) return;
		if (provider.method === 'ollama') return listLocalModels(id);
		fetchedEndpoints[id] = modelFetchEndpointKey(provider);
		try {
			const fetched = await settingsStore.fetchModelsFor(provider);
			const current = draft.providers.find((p) => p.id === id);
			if (current) patchProvider(id, mergeFetchedModels(current, fetched));
		} catch {
			// ModelStep shows the failure from settingsStore.modelFetchStatus.
		}
	}

	function selectModel(model: string) {
		if (!selectedProvider) return;
		patchProvider(selectedProvider.id, toggleEnabledModel(selectedProvider, model));
	}

	function addModel(model: string) {
		const patch = selectedProvider && withManualModel(selectedProvider, model);
		if (!selectedProvider || !patch) return;
		patchProvider(selectedProvider.id, patch);
		modelFilter = '';
	}

	function removeModel(model: string) {
		const patch = selectedProvider && withoutManualModel(selectedProvider, model);
		if (selectedProvider && patch) patchProvider(selectedProvider.id, patch);
	}

	async function saveAndConnect() {
		if (!defaultModel || saving) return;
		const chosen = defaultModel;
		const payload = memory.applyEmbeddingSelection();
		const memoryPayload = payload?.embedding.model.trim() ? payload : undefined;

		saving = true;
		saveError = '';
		try {
			await personas.apply();
			// Persona writes and instant preferences may have landed since the draft began.
			const latest = cloneCurrentSettings();
			const finalDraft = completedSetupSettings(
				{ ...latest, providers: draft.providers },
				selectedProviderIds,
				chosen,
				memoryPayload,
				!memoryPayload
			);
			// Diff providers against what the draft began with, so edits made elsewhere survive.
			await settingsStore.save(finalDraft, {
				exception: 'setup-wizard',
				base: {
					...latest,
					providers: base.providers,
					defaultProviderId: base.defaultProviderId,
					defaultModelId: base.defaultModelId
				},
				memory: memoryPayload
			});
			draft = cloneCurrentSettings();
			base = cloneCurrentSettings();
			await settingsStore.savePreferences({ hasCompletedSetup: true });
			connecting = true;
			connectionState.reconnect();
			const ready = await waitForReady(20);
			connecting = false;
			if (ready) await personas.openLead();
			else {
				saveError =
					'CometMind is still starting up. Your settings were saved — try sending a message in a moment.';
			}
			step = 'done';
			void refreshPreferences();
		} catch (err) {
			saveError = err instanceof Error ? err.message : 'Failed to save settings.';
		} finally {
			saving = false;
			connecting = false;
		}
	}

	function close() {
		if (saving) return;
		if (step !== 'done') {
			void settingsStore.savePreferences({ hasDismissedSetupWizard: true });
			// Who to talk to first needs no provider, so that choice survives a skip.
			void personas.openLead();
		}
		shellStore.closeSetup();
	}

	function toggleShowApiKey() {
		showApiKey = !showApiKey;
	}

	return {
		auth,
		memory,
		personas,
		rerun,
		get step() {
			return step;
		},
		get stepIndex() {
			return stepIndex;
		},
		get blocker() {
			return blocker;
		},
		get canAdvance() {
			return !blocker;
		},
		get saving() {
			return saving;
		},
		get saveError() {
			return saveError;
		},
		get connecting() {
			return connecting;
		},
		get modelFilter() {
			return modelFilter;
		},
		set modelFilter(value: string) {
			modelFilter = value;
		},
		get showApiKey() {
			return showApiKey;
		},
		get draft() {
			return draft;
		},
		get selectedProviderIds() {
			return selectedProviderIds;
		},
		get activeProviderId() {
			return activeProviderId;
		},
		get selectedProvider() {
			return selectedProvider;
		},
		get selectedProviders() {
			return selectedProviders;
		},
		get modelOptions() {
			return modelOptions;
		},
		get defaultModel() {
			return defaultModel;
		},
		get memoryLabel() {
			return memoryLabel;
		},
		get filteredModels() {
			return filteredModels;
		},
		get screenCapturePreferred() {
			return screenCapturePreferred;
		},
		get screenCaptureStatus() {
			return screenCaptureStatus;
		},
		get screenCaptureBusy() {
			return screenCaptureBusy;
		},
		get openAtLogin() {
			return openAtLogin;
		},
		get preferenceNote() {
			return preferenceNote;
		},
		canFetchModels,
		providerIsConnected,
		patchProvider,
		toggleProvider,
		showProvider,
		setDefaultModel,
		next,
		back,
		goTo,
		onWindowFocus,
		fetchModels,
		selectModel,
		addModel,
		removeModel,
		saveAndConnect,
		close,
		toggleShowApiKey,
		setWizardScreenCapture,
		setOpenAtLogin,
		changeWorkspace
	};
}

export type SetupWizardController = ReturnType<typeof createSetupWizardController>;
