<script lang="ts">
	import { onMount } from 'svelte';
	import { fade, fly, scale } from 'svelte/transition';
	import { prefersReducedMotion } from 'svelte/motion';
	import ClientTokenField from '#lib/features/settings/components/ClientTokenField.svelte';
	import { settingsStore } from '#lib/stores/settings.svelte.js';
	import { createSetupWizardController } from '#lib/features/onboarding/setup-wizard-controller.svelte.js';
	import WizardHeader from './setup-wizard/WizardHeader.svelte';
	import WizardFooter from './setup-wizard/WizardFooter.svelte';
	import PersonasStep from './setup-wizard/PersonasStep.svelte';
	import ProviderStep from './setup-wizard/ProviderStep.svelte';
	import ApiKeyStep from './setup-wizard/ApiKeyStep.svelte';
	import ModelStep from './setup-wizard/ModelStep.svelte';
	import EmbeddingStep from './setup-wizard/EmbeddingStep.svelte';
	import ConnectStep from './setup-wizard/ConnectStep.svelte';
	import DoneStep from './setup-wizard/DoneStep.svelte';

	const wizard = createSetupWizardController();
	onMount(wizard.personas.awaitRoster);
	const motion = (ms: number) => (prefersReducedMotion.current ? 0 : ms);

	function handleKeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || event.isComposing) return;
		event.preventDefault();
		if (wizard.step === 'model' && wizard.modelFilter) wizard.modelFilter = '';
		else wizard.close();
	}
</script>

<svelte:window onkeydown={handleKeydown} onfocus={wizard.onWindowFocus} />

<div
	class="settings-layer settings-ui setup-wizard-layer"
	transition:fade={{ duration: motion(140) }}
>
	<div class="scrim" aria-hidden="true"></div>
	<div
		class="wizard-modal"
		role="dialog"
		aria-modal="true"
		aria-labelledby="wizard-title"
		tabindex="-1"
		{@attach (node) => node.focus()}
		transition:scale={{ start: 0.97, duration: motion(160) }}
	>
		<WizardHeader {wizard} />

		{#if wizard.step !== 'done'}
			<div class="token">
				<ClientTokenField onlyWhenMissing onchange={wizard.onWindowFocus} />
			</div>
		{/if}

		{#key wizard.step}
			<div class="step-body" in:fly={{ x: 12, duration: motion(180) }}>
				<div class="setup-wizard-fields">
					{#if wizard.step === 'personas' && wizard.personas.loading}
						<p class="settings-field-hint" role="status">Loading your team…</p>
					{:else if wizard.step === 'personas'}
						<PersonasStep personas={wizard.personas} />
					{:else if wizard.step === 'provider'}
						<ProviderStep
							providers={wizard.draft.providers}
							selectedProviderIds={wizard.selectedProviderIds}
							guide={wizard.personas.lead.name}
							onToggle={wizard.toggleProvider}
						/>
					{:else if wizard.step === 'apikey'}
						<ApiKeyStep {wizard} />
					{:else if wizard.step === 'model'}
						<ModelStep
							providers={wizard.selectedProviders}
							activeProviderId={wizard.activeProviderId}
							provider={wizard.selectedProvider}
							filteredModels={wizard.filteredModels}
							bind:modelFilter={wizard.modelFilter}
							canFetch={wizard.canFetchModels}
							fetchStatus={wizard.selectedProvider
								? settingsStore.modelFetchStatus(wizard.selectedProvider)
								: undefined}
							modelOptions={wizard.modelOptions}
							defaultModel={wizard.defaultModel}
							findProvider={(id) => wizard.draft.providers.find((p) => p.id === id)}
							onShowProvider={wizard.showProvider}
							onFetchModels={() => void wizard.fetchModels()}
							onSelectModel={wizard.selectModel}
							onAddModel={wizard.addModel}
							onRemoveModel={wizard.removeModel}
							onPatchProvider={wizard.patchProvider}
							onSetDefault={wizard.setDefaultModel}
						/>
					{:else if wizard.step === 'embedding'}
						<EmbeddingStep memory={wizard.memory} />
					{:else if wizard.step === 'connect'}
						<ConnectStep {wizard} />
					{:else}
						<DoneStep {wizard} />
					{/if}
				</div>
			</div>
		{/key}

		<WizardFooter {wizard} />
	</div>
</div>

<style>
	.wizard-modal {
		position: relative;
		display: flex;
		flex-direction: column;
		width: min(640px, 100%);
		height: min(700px, calc(100vh - 2 * var(--space-30)));
		min-height: 0;
		overflow: hidden;
		background:
			linear-gradient(
				180deg,
				color-mix(in srgb, var(--hero-composer-glow-color) 9%, transparent),
				transparent 160px
			),
			var(--panel-bg);
		border: 1px solid var(--divider-alpha-95);
		border-radius: var(--radius-24);
		box-shadow: 0 22px 70px var(--ink-alpha-18);
		outline: none;
	}

	.token {
		flex: none;
		padding: 0 var(--space-24);
	}

	.step-body {
		flex: 1;
		min-height: 0;
		padding: var(--space-8) var(--space-24) var(--space-24);
		overflow: hidden auto;
	}
</style>
