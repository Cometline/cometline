<script lang="ts">
	import { X } from '@lucide/svelte';
	import SettingsButton from '#lib/features/settings/components/SettingsButton.svelte';
	import {
		STEP_EXPRESSIONS,
		STEP_ORDER,
		STEP_TITLES
	} from '#lib/features/onboarding/setup-wizard.js';
	import type { SetupWizardController } from '#lib/features/onboarding/setup-wizard-controller.svelte.js';
	import WizardFace from './WizardFace.svelte';

	let { wizard }: { wizard: SetupWizardController } = $props();

	const expression = $derived(
		wizard.saving ? 'swirl' : wizard.saveError ? 'wow' : STEP_EXPRESSIONS[wizard.step]
	);
</script>

<header>
	<div class="heading">
		<WizardFace
			persona={wizard.personas.lead}
			size={44}
			slot="guide"
			{expression}
			active={wizard.saving || wizard.step === 'done'}
		/>
		<div class="copy">
			<p>
				{wizard.rerun ? 'Cometline setup' : 'Welcome to Cometline'} · Step {wizard.stepIndex +
					1} of {STEP_ORDER.length}
			</p>
			<h2 id="wizard-title">{STEP_TITLES[wizard.step]}</h2>
		</div>
		<SettingsButton
			variant="icon"
			class="icon-button"
			aria-label="Close setup"
			disabled={wizard.saving}
			onclick={wizard.close}><X size={16} /></SettingsButton
		>
	</div>
	<ol aria-label="Setup progress">
		{#each STEP_ORDER as step, index (step)}
			<li>
				<button
					type="button"
					class={['setup-wizard-step', { reached: index <= wizard.stepIndex }]}
					aria-label={STEP_TITLES[step]}
					aria-current={index === wizard.stepIndex ? 'step' : undefined}
					title={STEP_TITLES[step]}
					disabled={index >= wizard.stepIndex || wizard.saving || wizard.step === 'done'}
					onclick={() => wizard.goTo(step)}><span></span></button
				>
			</li>
		{/each}
	</ol>
</header>

<style>
	header {
		display: grid;
		gap: var(--space-10);
		padding: var(--space-20) var(--space-24) var(--space-6);
	}

	.heading {
		display: flex;
		align-items: center;
		gap: var(--space-14);
	}

	.copy {
		min-width: 0;
	}

	h2 {
		margin: var(--space-2) 0 0;
		font-size: 19px;
		font-weight: 650;
		color: var(--text-main);
	}

	p {
		margin: 0;
		font-size: 12px;
		color: var(--text-muted);
	}

	ol {
		display: flex;
		gap: var(--space-5);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		display: flex;
		flex: 1;
	}
</style>
