<script lang="ts">
	import { ChevronLeft, ChevronRight, LoaderCircle } from '@lucide/svelte';
	import SettingsButton from '#lib/features/settings/components/SettingsButton.svelte';
	import type { SetupWizardController } from '#lib/features/onboarding/setup-wizard-controller.svelte.js';

	let { wizard }: { wizard: SetupWizardController } = $props();

	const skippingMemory = $derived(
		wizard.step === 'embedding' &&
			!wizard.memory.selectedEmbeddingKey &&
			!wizard.memory.keptEmbedding
	);
</script>

<footer>
	{#if wizard.step !== 'done'}
		<SettingsButton variant="link" disabled={wizard.saving} onclick={wizard.close}>
			{wizard.rerun ? 'Cancel' : 'Skip setup'}
		</SettingsButton>
	{/if}
	<p aria-live="polite">{wizard.blocker}</p>
	<div class="actions">
		{#if wizard.stepIndex > 0 && wizard.step !== 'done'}
			<SettingsButton disabled={wizard.saving} onclick={wizard.back}>
				<ChevronLeft size={14} />
				Back
			</SettingsButton>
		{/if}
		{#if wizard.step === 'connect'}
			<SettingsButton
				variant="primary"
				onclick={wizard.saveAndConnect}
				disabled={wizard.saving}
			>
				{#if wizard.saving}<LoaderCircle size={14} class="spin" />{/if}
				{wizard.connecting ? 'Connecting…' : wizard.saving ? 'Saving…' : 'Save & connect'}
			</SettingsButton>
		{:else if wizard.step === 'done'}
			<SettingsButton variant="primary" onclick={wizard.close}>
				Start chatting with {wizard.personas.lead.name}
			</SettingsButton>
		{:else}
			<SettingsButton variant="primary" onclick={wizard.next} disabled={!wizard.canAdvance}>
				{skippingMemory ? 'Skip for now' : 'Next'}
				<ChevronRight size={14} />
			</SettingsButton>
		{/if}
	</div>
</footer>

<style>
	footer {
		display: flex;
		align-items: center;
		gap: var(--space-14);
		padding: var(--space-14) var(--space-24);
		border-top: 1px solid var(--border-soft);
	}

	p {
		flex: 1;
		min-width: 0;
		margin: 0;
		font-size: 12px;
		line-height: 1.4;
		text-align: right;
		color: var(--text-muted);
	}

	.actions {
		display: flex;
		flex: none;
		gap: var(--space-8);
	}
</style>
