<script lang="ts">
	import { Check } from '@lucide/svelte';
	import SettingsField from '#lib/features/settings/components/SettingsField.svelte';
	import SettingsToggle from '#lib/features/settings/components/SettingsToggle.svelte';
	import { personaStyle } from '#lib/features/onboarding/setup-wizard.js';
	import type { SetupWizardPersonas } from '#lib/features/onboarding/setup-wizard-personas.svelte.js';
	import StepIntro from './StepIntro.svelte';
	import WizardFace from './WizardFace.svelte';

	let { personas }: { personas: SetupWizardPersonas } = $props();

	const keeper = $derived(personas.keeper.name);
	const anyOptional = $derived(personas.people.some(({ optional }) => optional));
</script>

<StepIntro>
	Each persona has its own space with separate chats and memories. Choose who you want to talk to
	first. You can switch any time from the sidebar.
</StepIntro>

<div class="team" role="group" aria-label="Who to talk to first">
	{#each personas.people as { persona, included, job, optional, editable } (persona.id)}
		{@const selected = personas.lead.id === persona.id}
		{@const about = personaStyle(persona.id)}
		<div class={['member', { out: !included }]}>
			<div class="member-head">
				<button
					type="button"
					aria-pressed={selected}
					aria-label="Start with {persona.name}"
					class={['setup-wizard-choice', { selected }]}
					onclick={() => personas.choose(persona.id)}
				>
					<WizardFace
						{persona}
						size={48}
						slot="card"
						active={selected}
						expression={selected ? 'happy' : included ? undefined : 'doze'}
					/>
					<span class="setup-wizard-choice-copy">
						<strong>{persona.name}</strong>
						{#if about.style || job}<small>{about.style || job}</small>{/if}
					</span>
					<span class="setup-wizard-check"><Check size={12} stroke-width={3} /></span>
				</button>
				{#if optional}
					<div class="keep">
						<span aria-hidden="true">Team</span>
						<SettingsToggle
							variant="compact"
							label="Keep {persona.name} on the team"
							bind:checked={
								() => included, (value) => personas.setIncluded(persona.id, value)
							}
						/>
					</div>
				{:else if anyOptional}
					<div class="keep"></div>
				{/if}
			</div>
			{#if editable && included}
				<div class={['job', { inset: anyOptional }]}>
					<SettingsField label="{persona.name}'s job (optional)">
						<input
							type="text"
							value={job}
							placeholder={about.jobHint}
							oninput={(e) => personas.setJob(persona.id, e.currentTarget.value)}
						/>
					</SettingsField>
				</div>
			{/if}
		</div>
	{/each}
</div>

<p class="settings-field-hint">
	{#if personas.canWrite && personas.team.length > 1}
		Give a teammate a job and {keeper} will hand over work that matches it. You can also ask any teammate
		to create a new persona.
	{/if}
	Change names, faces, SOUL prompts, and per-persona models later in Settings → Personas.
</p>

<style>
	.team {
		display: grid;
		gap: var(--space-12);
	}

	.member {
		display: grid;
		gap: var(--space-8);
	}

	.member-head {
		display: flex;
		align-items: center;
		gap: var(--space-12);
	}

	.out .member-head > :first-child {
		opacity: 0.6;
	}

	.keep {
		display: grid;
		flex: none;
		justify-items: center;
		gap: var(--space-4);
		width: 56px;
		font-size: 11px;
		color: var(--text-muted);
	}

	.job {
		padding-left: var(--space-12);
	}

	.inset {
		padding-right: calc(56px + var(--space-12));
	}
</style>
