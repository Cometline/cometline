<script lang="ts">
	import { fade, scale } from 'svelte/transition';
	import type { ProviderSettings } from '#lib/types.js';
	import { shellStore } from '#lib/stores/shell.svelte.js';
	import { settingsStore } from '#lib/stores/settings.svelte.js';
	import SettingsAppearancePanel from './SettingsAppearancePanel.svelte';
	import SettingsGeneralPanel from './SettingsGeneralPanel.svelte';
	import SettingsCometMindPanel from './SettingsCometMindPanel.svelte';
	import SettingsConnectorPanel from './SettingsConnectorPanel.svelte';
	import SettingsModelRolesPanel from './SettingsModelRolesPanel.svelte';
	import { normalizeModelRoleDraft } from '#lib/features/settings/model-role-draft.js';
	import SettingsMemoryPanel from './SettingsMemoryPanel.svelte';
	import SettingsShortcutsPanel from './SettingsShortcutsPanel.svelte';
	import SettingsProvidersPanel from './SettingsProvidersPanel.svelte';
	import SettingsTabPersistence from './SettingsTabPersistence.svelte';
	import SettingsPanelHeader from './settings-panel/SettingsPanelHeader.svelte';
	import SettingsPanelNav from './settings-panel/SettingsPanelNav.svelte';
	import SettingsPanelFooter from './settings-panel/SettingsPanelFooter.svelte';
	import SettingsPanelAppSection from './settings-panel/SettingsPanelAppSection.svelte';
	import SettingsPanelPersonaSection from './settings-panel/SettingsPanelPersonaSection.svelte';
	import SettingsPanelPersonaDialogs from './settings-panel/SettingsPanelPersonaDialogs.svelte';
	import { onMount } from 'svelte';
	import { refreshOrbSoulProposalPending } from '../orb-soul-proposal-client.svelte.js';
	import { createSettingsController } from '../settings-controller.svelte';
	import { createSettingsPanelController } from '../settings-panel-controller.svelte';
	import { createSettingsPanelPersonaEditor } from '../settings-panel-persona-editor.svelte';

	import type { SettingsPanelMode } from '../settings-panel-types';
	import {
		countEnabledModels,
		countEnabledProviders,
		filterProviderModels,
		modelsSectionWarningText
	} from '../settings-panel-models';
	import { cloneSettings } from '#lib/features/settings/settings-draft.js';

	let { mode = 'modal', onClose }: { mode?: SettingsPanelMode; onClose?: () => void } = $props();

	let draft = $state<ProviderSettings>(
		normalizeModelRoleDraft(cloneSettings(settingsStore.settings))
	);
	let selectedProviderId = $state<string>(settingsStore.settings.providers[0]?.id || '');
	let modelSearch = $state('');
	let cometmindPanel = $state<SettingsCometMindPanel | undefined>();
	let connectorPanel = $state<SettingsConnectorPanel | undefined>();
	let memoryPanel = $state<SettingsMemoryPanel | undefined>();

	let selectedProvider = $derived(
		draft.providers.find((p) => p.id === selectedProviderId) ?? draft.providers[0]
	);

	const settingsController = createSettingsController({
		getDraft: () => draft,
		getMemoryPanelDirty: () => memoryPanel?.isDirty?.() ?? false,
		getMemoryPanelBusy: () => memoryPanel?.isBusy?.() ?? false
	});

	const panelController = createSettingsPanelController({
		getDraft: () => draft,
		setDraft: (next) => {
			draft = normalizeModelRoleDraft(next);
		},
		getSelectedProviderId: () => selectedProviderId,
		setSelectedProviderId: (id) => {
			selectedProviderId = id;
		},
		getModelSearch: () => modelSearch,
		setModelSearch: (search) => {
			modelSearch = search;
		},
		getSelectedProvider: () => selectedProvider,
		getCometmindPanel: () => connectorPanel ?? cometmindPanel,
		getMemoryPanel: () => memoryPanel,
		closeSettings,
		getMode: () => mode,
		settingsController
	});

	const personaEditor = createSettingsPanelPersonaEditor({
		getApp: () => settingsStore.settings.app,
		patchPersonaPreferences: (id, changes, expected) =>
			settingsStore.patchPersonaPreferences(id, changes, expected),
		saveCustomPersona: panelController.saveCustomPersona,
		deleteCustomPersona: panelController.deleteCustomPersona
	});

	onMount(() => {
		void refreshOrbSoulProposalPending();
		const detachProposal = window.electronAPI?.onOrbSoulProposalChanged?.(() => {
			void refreshOrbSoulProposalPending();
			void personaEditor.checkPersonaEditorSoulStale();
		});
		const detachSettings = window.electronAPI?.onProviderSettingsChanged?.((settings) => {
			void refreshOrbSoulProposalPending();
			void personaEditor.refreshOpenProfile(settings.app);
		});
		return () => {
			detachProposal?.();
			detachSettings?.();
		};
	});

	let filteredModels = $derived(filterProviderModels(selectedProvider, modelSearch));

	function closeSettings() {
		onClose?.();
		if (!onClose) shellStore.closeSettings();
	}

	let enabledProviderCount = $derived(countEnabledProviders(draft.providers));
	let enabledModelCount = $derived(countEnabledModels(draft.providers));

	let modelsSectionWarning = $derived(
		modelsSectionWarningText(
			settingsController.activeSection,
			settingsController.hasPendingChanges,
			enabledModelCount
		)
	);

	$effect(() => {
		const { personas, personaId } = settingsStore.settings.app;
		draft.app.personas = $state.snapshot(personas);
		draft.app.personaId = personaId;
	});

	onMount(() => panelController.initElectron());
</script>

<div
	class="settings-layer"
	class:window-mode={mode === 'window'}
	transition:fade={{ duration: mode === 'modal' ? 120 : 0 }}
>
	{#if mode === 'modal'}
		<button class="scrim" aria-label="Close settings" onclick={closeSettings}></button>
	{/if}
	<div
		class="modal settings-ui"
		class:window-mode={mode === 'window'}
		role={mode === 'modal' ? 'dialog' : undefined}
		aria-modal={mode === 'modal' ? 'true' : undefined}
		aria-labelledby="settings-title"
		transition:scale={{
			start: mode === 'modal' ? 0.97 : 1,
			duration: mode === 'modal' ? 140 : 0
		}}
	>
		<SettingsPanelHeader
			{mode}
			activeSection={settingsController.activeSection}
			onClose={closeSettings}
		/>

		<div class="settings-body">
			<SettingsPanelNav
				activeSection={settingsController.activeSection}
				navSectionDirty={settingsController.navSectionDirty}
				onSelect={panelController.selectSection}
			/>

			<div class="settings-pane scrollbar-none">
				{#if settingsController.activeSection === 'models'}
					<div class="settings-panel-stack">
						<SettingsTabPersistence section="models" />
						<SettingsProvidersPanel
							providers={draft.providers}
							bind:selectedProviderId
							bind:modelSearch
							{enabledProviderCount}
							{filteredModels}
							{selectedProvider}
							codexAuthStatus={panelController.codexAuthStatus}
							checkingCodexAuth={panelController.checkingCodexAuth}
							startingCodexLogin={panelController.startingCodexLogin}
							xaiAuthStatus={panelController.xaiAuthStatus}
							checkingXaiAuth={panelController.checkingXaiAuth}
							startingXaiLogin={panelController.startingXaiLogin}
							onAddProvider={panelController.addProvider}
							onRemoveProvider={panelController.removeProvider}
							onToggleProvider={panelController.toggleProvider}
							onUpdateSelected={panelController.updateSelected}
							onSetMethod={panelController.setSelectedMethod}
							onAddModel={panelController.addModel}
							onRemoveModel={panelController.removeModel}
							onFetchModels={panelController.fetchModels}
							onToggleModel={panelController.toggleModel}
							onStartCodexLogin={panelController.startCodexLogin}
							onRefreshCodexAuth={panelController.refreshCodexAuthStatus}
							onStartXaiLogin={panelController.startXaiLogin}
							onRefreshXaiAuth={panelController.refreshXaiAuthStatus}
						/>
						<SettingsModelRolesPanel
							bind:cometmind={draft.cometmind}
							bind:defaultModelId={draft.defaultModelId}
							bind:defaultProviderId={draft.defaultProviderId}
							providers={draft.providers}
							memoryPanel={memoryPanel?.controller()}
						/>
					</div>
					{#key panelController.memoryPanelKey}
						<div class="memory-panel-host" hidden>
							<SettingsMemoryPanel
								bind:this={memoryPanel}
								providers={draft.providers}
								savedEmbedding={draft.cometmind.memory.embedding}
								onEmbeddingSaved={panelController.persistMemoryEmbedding}
							/>
						</div>
					{/key}
				{:else if settingsController.activeSection === 'memory'}
					<div class="settings-panel-stack">
						<SettingsTabPersistence section="memory" />
						{#key panelController.memoryPanelKey}
							<div class="memory-panel-host">
								<SettingsMemoryPanel
									bind:this={memoryPanel}
									providers={draft.providers}
									savedEmbedding={draft.cometmind.memory.embedding}
									onEmbeddingSaved={panelController.persistMemoryEmbedding}
								/>
							</div>
						{/key}
					</div>
				{:else if settingsController.activeSection === 'connector'}
					<div class="settings-panel-stack">
						<SettingsTabPersistence section="connector" />
						{#key panelController.cometmindPanelKey}
							<SettingsConnectorPanel
								bind:this={connectorPanel}
								bind:mcp={draft.cometmind.mcp}
								onPersistBeforeRuntimeAction={panelController.persistDraftForRuntime}
							/>
						{/key}
					</div>
				{:else if settingsController.activeSection === 'personas'}
					<div class="persona-page">
						<SettingsTabPersistence section="personas" />
						<div class="persona-shell">
							<aside class="persona-sidebar">
								<SettingsPanelPersonaSection
									app={settingsStore.settings.app}
									editor={personaEditor}
								/>
							</aside>
							<section class="persona-detail scrollbar-none">
								<SettingsPanelPersonaDialogs editor={personaEditor} showSave={false} />
							</section>
						</div>
					</div>
				{:else if settingsController.activeSection === 'shortcuts'}
					<div class="settings-panel-stack">
						<SettingsTabPersistence section="shortcuts" />
						<SettingsShortcutsPanel
							shortcuts={draft.shortcuts}
							onChange={panelController.updateShortcut}
						/>
					</div>
				{:else}
					<div class="settings-panel-stack">
						<SettingsTabPersistence section="app" />
						<SettingsCometMindPanel
							bind:this={cometmindPanel}
							bind:cometmind={draft.cometmind}
							providers={draft.providers}
							onPickWorkspace={panelController.pickGatewayWorkspace}
						/>
						<SettingsAppearancePanel
							bind:caretTrail={draft.appearance.caretTrail}
							bind:terminal={draft.appearance.terminal}
							bind:responseCompleteSound={draft.appearance.responseCompleteSound}
						/>
						<SettingsGeneralPanel
							bind:openAtLogin={draft.app.openAtLogin}
							bind:screenCapturePreferred={draft.app.screenCapturePreferred}
							screenCaptureStatus={panelController.screenCaptureStatus}
							bind:confirmCloseOnCmdW={draft.app.confirmCloseOnCmdW}
							bind:confirmBeforeDeletingChats={draft.app.confirmBeforeDeletingChats}
							bind:confirmBeforeDeletingMedia={draft.app.confirmBeforeDeletingMedia}
							bind:fileSearchSource={draft.app.fileSearchSource}
							bind:miniWindowInactivityTimeoutMinutes={
								draft.app.miniWindowInactivityTimeoutMinutes
							}
							bind:storage={draft.cometmind.storage}
							onOpenAtLoginChange={panelController.setOpenAtLogin}
							onScreenCapturePreferredChange={panelController.setScreenCapturePreferred}
							onOpenScreenCaptureSettings={panelController.openScreenCaptureSettings}
							onConfirmCloseOnCmdWChange={panelController.setConfirmCloseOnCmdW}
							onConfirmBeforeDeletingChatsChange={panelController.setConfirmBeforeDeletingChats}
							onConfirmBeforeDeletingMediaChange={panelController.setConfirmBeforeDeletingMedia}
							onFileSearchSourceChange={panelController.setFileSearchSource}
						/>
						<SettingsPanelAppSection controller={panelController} />
					</div>
				{/if}
			</div>
		</div>

		<SettingsPanelFooter
			status={settingsController.status}
			hasPendingChanges={settingsController.hasPendingChanges}
			{modelsSectionWarning}
			saveDisabled={settingsController.saveDisabled}
			onDiscard={panelController.discardSettings}
			onSave={panelController.save}
			personaSave={settingsController.activeSection === 'personas' &&
			personaEditor.personaEditorOpen
				? {
						busy: personaEditor.personaEditorBusy,
						save: () => void personaEditor.submitPersonaEditor()
					}
				: undefined}
		/>
	</div>
</div>

<style>
	.settings-layer {
		position: fixed;
		inset: 0;
		z-index: 80;
		display: grid;
		place-items: center;
		padding: 30px;
	}

	.settings-layer.window-mode {
		position: relative;
		min-height: 100vh;
		padding: 0;
		background: rgba(255, 255, 255, 0.96);
	}

	.scrim {
		position: absolute;
		inset: 0;
		border: none;
		background: rgba(17, 24, 39, 0.18);
		backdrop-filter: blur(12px);
	}

	.modal {
		position: relative;
		display: flex;
		flex-direction: column;
		width: min(980px, 100%);
		height: min(760px, calc(100vh - 60px));
		max-height: min(760px, calc(100vh - 60px));
		overflow: hidden;
		background: rgba(255, 255, 255, 0.96);
		border: 1px solid rgba(229, 231, 235, 0.95);
		border-radius: 22px;
		box-shadow: 0 22px 70px rgba(15, 23, 42, 0.18);
		padding: 18px;
	}

	.modal.window-mode {
		width: 100%;
		height: 100vh;
		max-height: none;
		background: rgba(255, 255, 255, 0.96);
		border: none;
		border-radius: 0;
		box-shadow: none;
		padding: 0 28px 16px;
		-webkit-app-region: no-drag;
	}

	.modal.window-mode .settings-body {
		display: flex;
		flex-direction: column;
		gap: 0;
		padding: 6px 0 18px;
	}

	.modal.window-mode .settings-pane {
		width: min(100%, 1160px);
		margin: 0 auto;
		padding: 18px 2px 0;
	}

	.settings-body {
		display: grid;
		grid-template-columns: 168px 1fr;
		gap: 16px;
		flex: 1;
		min-height: 0;
		overflow: hidden;
		padding: 16px 0;
	}

	.settings-pane {
		min-width: 0;
		min-height: 0;
		overflow-y: auto;
	}

	.memory-panel-host[hidden] {
		display: none;
	}

	.persona-page {
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-width: 0;
	}

	.persona-shell {
		display: grid;
		grid-template-columns: 220px minmax(0, 1fr);
		gap: 14px;
		min-height: 480px;
		align-items: start;
	}

	.persona-sidebar {
		min-width: 0;
		padding-right: 12px;
		border-right: 1px solid var(--border-soft);
	}

	.persona-detail {
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-width: 0;
		max-height: min(640px, calc(100vh - 220px));
		overflow: hidden;
		padding: 4px 4px 16px;
	}

	.persona-detail :global(.persona-filters) {
		position: sticky;
		top: 0;
		z-index: 2;
		flex: 0 0 auto;
	}

	.persona-detail :global(.persona-editor-panel),
	.persona-detail :global([aria-label='Persona memories']),
	.persona-detail :global([aria-label='Persona Discord gateway']) {
		min-height: 0;
		overflow: auto;
	}

	@media (max-width: 780px) {
		.settings-body {
			grid-template-columns: 1fr;
		}

		.modal {
			height: calc(100vh - 40px);
			max-height: calc(100vh - 40px);
		}

		.modal.window-mode {
			height: 100vh;
			max-height: none;
			padding: 0 18px 18px;
		}

		.modal.window-mode .settings-body {
			display: flex;
		}
	}
</style>
