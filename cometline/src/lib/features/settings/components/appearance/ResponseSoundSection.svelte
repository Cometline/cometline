<script lang="ts">
	import SettingsToggle from '../SettingsToggle.svelte';
	import SettingsSection from '../SettingsSection.svelte';
	import SettingsButton from '../SettingsButton.svelte';
	import type { ResponseCompleteSoundSettings } from '#lib/types.js';
	import { playResponseCompleteSound } from '#lib/sound/response-complete.js';

	let {
		responseCompleteSound = $bindable()
	}: { responseCompleteSound: ResponseCompleteSoundSettings } = $props();

	let volumePercent = $derived(Math.round(responseCompleteSound.volume * 100));

	function previewResponseSound() {
		playResponseCompleteSound({
			...responseCompleteSound,
			force: true
		});
	}
</script>

<SettingsSection title="Agent run sound">
	{#snippet description()}Play a short chime when an agent run completes, is stopped, or fails,
		and when it asks you to choose.{/snippet}
	{#snippet actions()}<SettingsToggle
			variant="accent"
			label="Toggle agent run sound"
			checked={responseCompleteSound.enabled}
			onclick={() =>
				(responseCompleteSound = {
					...responseCompleteSound,
					enabled: !responseCompleteSound.enabled
				})}
		/>{/snippet}
	<div class="sound-settings-row">
		<label class="sound-volume-field">
			<span class="sound-volume-label">
				<span>Volume</span>
				<span class="sound-volume-value" aria-live="polite">{volumePercent}%</span>
			</span>
			<input
				type="range"
				min="0"
				max="1"
				step="0.01"
				value={responseCompleteSound.volume}
				disabled={!responseCompleteSound.enabled}
				aria-label="Agent run sound volume"
				aria-valuetext={`${volumePercent}%`}
				oninput={(e) =>
					(responseCompleteSound = {
						...responseCompleteSound,
						volume: Number(e.currentTarget.value)
					})}
			/>
		</label>
		<SettingsButton
			class="preview-sound-button"
			disabled={responseCompleteSound.volume <= 0}
			onclick={previewResponseSound}
		>
			Preview
		</SettingsButton>
	</div>
</SettingsSection>

<style>
	.sound-settings-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: var(--space-14);
		align-items: end;
	}

	.sound-volume-field {
		min-width: 0;
	}

	.sound-volume-label {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-12);
	}

	.sound-volume-value {
		font-variant-numeric: tabular-nums;
		color: var(--text-main);
	}

	label {
		display: grid;
		gap: var(--space-6);
		font-size: 12px;
		font-weight: 600;
		color: var(--text-muted);
	}

	input[type='range'] {
		accent-color: var(--hero-composer-glow-color);
	}

	input:disabled {
		cursor: not-allowed;
		opacity: 0.56;
	}

	@media (max-width: 780px) {
		.sound-settings-row {
			grid-template-columns: 1fr;
		}
	}
</style>
