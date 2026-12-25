import { describe, expect, it } from 'vitest';
import {
	DEFAULT_HERO_COMPOSER_APPEARANCE,
	HERO_COMPOSER_PRESETS,
	HERO_COMPOSER_PRESET_BLUE,
	HERO_COMPOSER_PRESET_CLAY,
	HERO_COMPOSER_PRESET_ROSE,
	appearanceAfterPersonaChange,
	defaultHeroComposerForPersona,
	normalizeHeroComposerAppearance,
	saveHeroComposerForPersona
} from './hero-composer-appearance';
import { defaultSettings } from '#lib/features/settings/schema.js';

describe('hero composer presets', () => {
	it('defaults to the clay glow and gray border', () => {
		expect(HERO_COMPOSER_PRESETS.map((preset) => preset.id)).toEqual(['clay', 'blue', 'rose']);
		expect(DEFAULT_HERO_COMPOSER_APPEARANCE).toEqual(HERO_COMPOSER_PRESET_CLAY);
		expect(normalizeHeroComposerAppearance(undefined)).toEqual(HERO_COMPOSER_PRESET_CLAY);
	});

	it('keeps an explicit blue or rose selection', () => {
		expect(normalizeHeroComposerAppearance({ presetId: 'blue' }).presetId).toBe('blue');
		expect(normalizeHeroComposerAppearance({ presetId: 'rose' }).presetId).toBe('rose');
	});

	it('defaults Souma to blue and every other space to clay', () => {
		expect(defaultHeroComposerForPersona('souma')).toEqual(HERO_COMPOSER_PRESET_BLUE);
		expect(defaultHeroComposerForPersona('minako')).toEqual(HERO_COMPOSER_PRESET_CLAY);
		expect(defaultHeroComposerForPersona('nova')).toEqual(HERO_COMPOSER_PRESET_CLAY);
	});

	it('saves the edited glow onto the current space only', () => {
		const appearance = defaultSettings().appearance;
		const saved = saveHeroComposerForPersona(
			{ ...appearance, heroComposer: { ...HERO_COMPOSER_PRESET_ROSE } },
			'minako'
		);
		expect(saved.heroComposerByPersona.minako.presetId).toBe('rose');
		expect(saved.heroComposerByPersona.souma.presetId).toBe('blue');
	});

	it('loads the next space glow when the settings persona changes', () => {
		const appearance = saveHeroComposerForPersona(
			{ ...defaultSettings().appearance, heroComposer: { ...HERO_COMPOSER_PRESET_ROSE } },
			'minako'
		);
		const next = appearanceAfterPersonaChange(appearance, 'minako', 'souma');
		expect(next.heroComposer.presetId).toBe('blue');
		expect(next.heroComposerByPersona.minako.presetId).toBe('rose');
	});
});
