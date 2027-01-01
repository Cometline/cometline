<script lang="ts">
	import SettingsToggle from '../SettingsToggle.svelte';
	import SettingsField from '../SettingsField.svelte';
	import SettingsSection from '../SettingsSection.svelte';
	import type { CaretTrailSettings } from '#lib/types.js';

	let { caretTrail = $bindable() }: { caretTrail: CaretTrailSettings } = $props();
</script>

<SettingsSection
	title="Input caret trail"
	description="The custom caret color follows the Hero glow color above."
>
	{#snippet actions()}<SettingsToggle
			variant="accent"
			label="Toggle input caret trail"
			checked={caretTrail.enabled}
			onclick={() => (caretTrail = { ...caretTrail, enabled: !caretTrail.enabled })}
		/>{/snippet}
	<div class="slider-grid">
		<SettingsField label="Trail intensity">
			<input
				type="range"
				min="0"
				max="1"
				step="0.01"
				value={caretTrail.intensity}
				oninput={(e) =>
					(caretTrail = {
						...caretTrail,
						intensity: Number(e.currentTarget.value)
					})}
			/>
		</SettingsField>

		<SettingsField label="Animation speed">
			<input
				type="range"
				min="0"
				max="1"
				step="0.01"
				value={caretTrail.speed}
				oninput={(e) =>
					(caretTrail = { ...caretTrail, speed: Number(e.currentTarget.value) })}
			/>
		</SettingsField>
	</div>
</SettingsSection>

<style>
	.slider-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-14);
	}

	input[type='range'] {
		accent-color: var(--hero-composer-glow-color);
	}

	@media (max-width: 780px) {
		.slider-grid {
			grid-template-columns: 1fr;
		}
	}
</style>
