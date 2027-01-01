<script lang="ts">
	import SettingsButton from '../SettingsButton.svelte';
	import type { HeroComposerAppearance } from '#lib/types.js';
	import {
		HERO_COMPOSER_PRESETS,
		type HeroComposerPreset,
		type HeroComposerPresetSelection
	} from '#lib/hero-composer-appearance.js';

	let {
		appearance,
		activePreset,
		onApplyPreset,
		onSelectCustom
	}: {
		appearance: HeroComposerAppearance;
		activePreset: HeroComposerPresetSelection;
		onApplyPreset: (preset: HeroComposerPreset) => void;
		onSelectCustom: () => void;
	} = $props();

	let hasCustomPreset = $derived(Boolean(appearance.customPreset));
</script>

<div class="preset-group">
	<span class="field-label">Presets</span>
	<div class="preset-row" role="group" aria-label="Hero glow presets">
		{#each HERO_COMPOSER_PRESETS as preset (preset.id)}
			<SettingsButton
				variant="tile"
				class="preset-chip"
				selected={activePreset === preset.id}
				aria-pressed={activePreset === preset.id}
				onclick={() => onApplyPreset(preset)}
			>
				<span
					class="preset-swatch"
					style="background: linear-gradient(135deg, {preset.appearance
						.glowColor} 0%, {preset.appearance.ringColor} 100%)"
					aria-hidden="true"
				></span>
				{preset.label}
			</SettingsButton>
		{/each}
		<SettingsButton
			variant="tile"
			class="preset-chip custom-preset-chip"
			selected={activePreset === 'custom'}
			aria-pressed={activePreset === 'custom'}
			onclick={onSelectCustom}
		>
			<span
				class="preset-swatch"
				class:empty={!hasCustomPreset}
				style={hasCustomPreset
					? `background: linear-gradient(135deg, ${appearance.customPreset?.glowColor} 0%, ${appearance.customPreset?.ringColor} 100%)`
					: 'background: linear-gradient(135deg, var(--color-23232a) 0%, var(--color-454553) 100%)'}
				aria-hidden="true"
			></span>
			Custom
		</SettingsButton>
	</div>
</div>

<style>
	.preset-row {
		display: flex;
		align-items: center;
	}

	.preset-group {
		display: grid;
		gap: var(--space-8);
	}

	.field-label {
		font-size: 12px;
		font-weight: 600;
		color: var(--text-muted);
	}

	.preset-row {
		flex-wrap: wrap;
		gap: var(--space-8);
	}

	.preset-swatch {
		width: 22px;
		height: 22px;
		border-radius: var(--radius-pill);
		border: 1px solid var(--surface-alpha-80);
		box-shadow: inset 0 0 0 1px var(--ink-alpha-8);
		flex-shrink: 0;
	}

	.preset-swatch.empty {
		background:
			linear-gradient(90deg, transparent 9px, var(--ink-alpha-16) 9px 11px, transparent 11px),
			linear-gradient(0deg, transparent 9px, var(--ink-alpha-16) 9px 11px, transparent 11px),
			var(--ink-alpha-4);
	}
</style>
