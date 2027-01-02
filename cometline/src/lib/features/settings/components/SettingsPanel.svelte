<script lang="ts">
	import { fade, scale } from 'svelte/transition';
	import { shellStore } from '#lib/stores/shell.svelte.js';
	import { settingsStore } from '#lib/stores/settings.svelte.js';
	import SettingsAppearancePanel from './SettingsAppearancePanel.svelte';
	import SettingsGeneralPanel from './SettingsGeneralPanel.svelte';
	import SettingsCometMindPanel from './SettingsCometMindPanel.svelte';
	import SettingsConnectorPanel from './SettingsConnectorPanel.svelte';
	import SettingsModelRolesPanel from './SettingsModelRolesPanel.svelte';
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
	import { createSettingsPanelApp } from '../settings-panel-app.svelte';
	import { createSettingsPanelPersistence } from '../settings-panel-persistence.svelte';
	import { createSettingsPanelProviders } from '../settings-panel-providers.svelte';
	import { createSettingsPanelPersonaEditor } from '../settings-panel-persona-editor.svelte';

	import type { SettingsPanelMode } from '../settings-panel-types';
	import {
		countEnabledModels,
		countEnabledProviders,
		filterProviderModels,
		modelsSectionWarningText
	} from '../settings-panel-models';

	let { mode = 'modal', onClose }: { mode?: SettingsPanelMode; onClose?: () => void } = $props();

	let cometmindPanel = $state<SettingsCometMindPanel | undefined>();
	let connectorPanel = $state<SettingsConnectorPanel | undefined>();
	let memoryPanel = $state<SettingsMemoryPanel | undefined>();

	const settingsController = createSettingsController({
		getCometmindPanel: () => connectorPanel ?? cometmindPanel,
		getMemoryPanel: () => memoryPanel
	});
	const draft = $derived(settingsController.draft);
	const providersController = createSettingsPanelProviders(settingsController);
	const appController = createSettingsPanelApp(() => mode);
	const personaPersistence = createSettingsPanelPersistence();

	const personaEditor = createSettingsPanelPersonaEditor({
		getApp: () => settingsStore.settings.app,
		patchPersonaPreferences: (id, changes, expected) =>
			settingsStore.patchPersonaPreferences(id, changes, expected),
		saveCustomPersona: personaPersistence.saveCustomPersona,
		deleteCustomPersona: personaPersistence.deleteCustomPersona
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

	let filteredModels = $derived(
		filterProviderModels(settingsController.selectedProvider, settingsController.modelSearch)
	);

	function closeSettings() {
		onClose?.();
		if (!onClose) shellStore.closeSettings();
	}

	function discardSettings() {
		settingsController.discard();
		appController.clearWorkspacePruneMessage();
		closeSettings();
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

	onMount(() => {
		if (!window.electronAPI) return;
		settingsController.loadDesktopPreferences();
		providersController.refreshAuthStatus();
		return appController.connect();
	});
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
				onSelect={settingsController.selectSection}
			/>

			<div class="settings-pane scrollbar-none">
				{#if settingsController.activeSection === 'models'}
					<div class="settings-panel-stack">
						<SettingsTabPersistence section="models" />
						<SettingsProvidersPanel
							providers={draft.providers}
							bind:selectedProviderId={settingsController.selectedProviderId}
							bind:modelSearch={settingsController.modelSearch}
							{enabledProviderCount}
							{filteredModels}
							selectedProvider={settingsController.selectedProvider}
							codexAuthStatus={providersController.codexAuthStatus}
							checkingCodexAuth={providersController.checkingCodexAuth}
							startingCodexLogin={providersController.startingCodexLogin}
							xaiAuthStatus={providersController.xaiAuthStatus}
							checkingXaiAuth={providersController.checkingXaiAuth}
							startingXaiLogin={providersController.startingXaiLogin}
							onAddProvider={providersController.addProvider}
							onRemoveProvider={providersController.removeProvider}
							onToggleProvider={providersController.toggleProvider}
							onUpdateSelected={providersController.updateSelected}
							onSetMethod={providersController.setSelectedMethod}
							onAddModel={providersController.addModel}
							onRemoveModel={providersController.removeModel}
							onFetchModels={providersController.fetchModels}
							onToggleModel={providersController.toggleModel}
							onStartCodexLogin={providersController.startCodexLogin}
							onRefreshCodexAuth={providersController.refreshCodexAuthStatus}
							onStartXaiLogin={providersController.startXaiLogin}
							onRefreshXaiAuth={providersController.refreshXaiAuthStatus}
						/>
						<SettingsModelRolesPanel
							bind:cometmind={draft.cometmind}
							bind:defaultModelId={draft.defaultModelId}
							bind:defaultProviderId={draft.defaultProviderId}
							providers={draft.providers}
						/>
					</div>
					{#key settingsController.memoryPanelKey}
						<div class="memory-panel-host" hidden>
							<SettingsMemoryPanel
								bind:this={memoryPanel}
								providers={draft.providers}
								savedEmbedding={draft.cometmind.memory.embedding}
								onEmbeddingSaved={settingsController.persistMemoryEmbedding}
							/>
						</div>
					{/key}
				{:else if settingsController.activeSection === 'memory'}
					<div class="settings-panel-stack">
						<SettingsTabPersistence section="memory" />
						{#key settingsController.memoryPanelKey}
							<div class="memory-panel-host">
								<SettingsMemoryPanel
									bind:this={memoryPanel}
									providers={draft.providers}
									savedEmbedding={draft.cometmind.memory.embedding}
									onEmbeddingSaved={settingsController.persistMemoryEmbedding}
								/>
							</div>
						{/key}
					</div>
				{:else if settingsController.activeSection === 'connector'}
					<div class="settings-panel-stack">
						<SettingsTabPersistence section="connector" />
						{#key settingsController.cometmindPanelKey}
							<SettingsConnectorPanel
								bind:this={connectorPanel}
								bind:mcp={draft.cometmind.mcp}
								onPersistBeforeRuntimeAction={settingsController.persistDraftForRuntime}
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
								<SettingsPanelPersonaDialogs
									editor={personaEditor}
									showSave={false}
								/>
							</section>
						</div>
					</div>
				{:else if settingsController.activeSection === 'shortcuts'}
					<div class="settings-panel-stack">
						<SettingsTabPersistence section="shortcuts" />
						<SettingsShortcutsPanel
							shortcuts={draft.shortcuts}
							onChange={settingsController.updateShortcut}
						/>
					</div>
				{:else}
					<div class="settings-panel-stack">
						<SettingsTabPersistence section="app" />
						<SettingsCometMindPanel
							bind:this={cometmindPanel}
							bind:cometmind={draft.cometmind}
							providers={draft.providers}
							onPickWorkspace={settingsController.pickGatewayWorkspace}
						/>
						<SettingsAppearancePanel
							bind:caretTrail={draft.appearance.caretTrail}
							bind:terminal={draft.appearance.terminal}
							bind:responseCompleteSound={draft.appearance.responseCompleteSound}
						/>
						<SettingsGeneralPanel
							bind:openAtLogin={draft.app.openAtLogin}
							bind:screenCapturePreferred={draft.app.screenCapturePreferred}
							screenCaptureStatus={settingsController.screenCaptureStatus}
							preferences={draft.app}
							bind:miniWindowInactivityTimeoutMinutes={
								draft.app.miniWindowInactivityTimeoutMinutes
							}
							bind:storage={draft.cometmind.storage}
							onOpenAtLoginChange={settingsController.setOpenAtLogin}
							onScreenCapturePreferredChange={settingsController.setScreenCapturePreferred}
							onOpenScreenCaptureSettings={settingsController.openScreenCaptureSettings}
							onPreferenceChange={settingsController.setPreference}
						/>
						<SettingsPanelAppSection controller={appController} />
					</div>
				{/if}
			</div>
		</div>

		<SettingsPanelFooter
			status={settingsController.status}
			hasPendingChanges={settingsController.hasPendingChanges}
			{modelsSectionWarning}
			saveDisabled={settingsController.saveDisabled}
			onDiscard={discardSettings}
			onSave={settingsController.save}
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
	.modal {
		position: relative;
		display: flex;
		flex-direction: column;
		width: min(980px, 100%);
		height: min(760px, calc(100vh - 60px));
		max-height: min(760px, calc(100vh - 60px));
		overflow: hidden;
		background: var(--surface-alpha-96);
		border: 1px solid var(--divider-alpha-95);
		border-radius: 22px;
		box-shadow: 0 22px 70px var(--ink-alpha-18);
		padding: var(--space-18);
	}

	.modal.window-mode {
		width: 100%;
		height: 100vh;
		max-height: none;
		background: var(--surface-alpha-96);
		border: none;
		border-radius: 0;
		box-shadow: none;
		padding: 0 var(--space-28) var(--space-16);
		-webkit-app-region: no-drag;
	}

	.memory-panel-host[hidden] {
		display: none;
	}

	.persona-page {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
		min-width: 0;
	}

	.persona-shell {
		display: grid;
		grid-template-columns: 220px minmax(0, 1fr);
		gap: var(--space-14);
		min-height: 480px;
		align-items: start;
	}

	.persona-sidebar {
		min-width: 0;
		padding-right: var(--space-12);
		border-right: 1px solid var(--border-soft);
	}

	.persona-detail {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
		min-width: 0;
		max-height: min(640px, calc(100vh - 220px));
		overflow: hidden;
		padding: var(--space-4) var(--space-4) var(--space-16);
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
		.modal {
			height: calc(100vh - 40px);
			max-height: calc(100vh - 40px);
		}

		.modal.window-mode {
			height: 100vh;
			max-height: none;
			padding: 0 var(--space-18) var(--space-18);
		}
	}
</style>
