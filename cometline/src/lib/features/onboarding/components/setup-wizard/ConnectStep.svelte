<script lang="ts">
	import type { Snippet } from 'svelte';
	import SettingsButton from '#lib/features/settings/components/SettingsButton.svelte';
	import { providerLabel, type SetupWizardStep } from '#lib/features/onboarding/setup-wizard.js';
	import type { SetupWizardController } from '#lib/features/onboarding/setup-wizard-controller.svelte.js';
	import StepIntro from './StepIntro.svelte';
	import WizardFace from './WizardFace.svelte';

	let { wizard }: { wizard: SetupWizardController } = $props();
</script>

{#snippet row(label: string, step: SetupWizardStep, value: Snippet)}
	<div class="settings-row">
		<div class="settings-row-copy">
			<span class="settings-row-label">{label}</span>
			<span class="settings-row-value">{@render value()}</span>
		</div>
		<SettingsButton
			variant="link"
			aria-label="Edit {label.toLowerCase()}"
			disabled={wizard.saving}
			onclick={() => wizard.goTo(step)}>Edit</SettingsButton
		>
	</div>
{/snippet}

{#snippet team()}
	<span class="team">
		{#each wizard.personas.team as { persona } (persona.id)}
			<span class="member">
				<WizardFace {persona} size={22} slot="review" />
				{persona.name}
			</span>
		{/each}
	</span>
{/snippet}
{#snippet providers()}{wizard.selectedProviders.map(providerLabel).join(', ')}{/snippet}
{#snippet model()}
	{wizard.defaultModel
		? `${wizard.defaultModel.providerName} · ${wizard.defaultModel.modelId}`
		: '—'}
	{#if wizard.modelOptions.length > 1}
		<span class="more">+{wizard.modelOptions.length - 1} more</span>
	{/if}
{/snippet}
{#snippet memory()}{wizard.memoryLabel}{/snippet}

<StepIntro>
	Check your choices, then save. Cometline will connect and open
	<strong>{wizard.personas.lead.name}</strong>'s space.
</StepIntro>
<div class="settings-panel-frame">
	{@render row('Team', 'personas', team)}
	{@render row('Providers', 'provider', providers)}
	{@render row('Default model', 'model', model)}
	{@render row('Memory', 'embedding', memory)}
</div>
{#if wizard.saveError}
	<p class="settings-field-hint error" role="alert">{wizard.saveError}</p>
{/if}

<style>
	.team {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-6) var(--space-14);
	}

	.member {
		display: inline-flex;
		align-items: center;
		gap: var(--space-6);
	}

	.more {
		margin-left: var(--space-4);
		font-weight: 500;
		color: var(--text-muted);
	}
</style>
