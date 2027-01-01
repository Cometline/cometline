import { describe, expect, it } from 'vitest';
import {
	DEFAULT_HERO_COMPOSER_APPEARANCE,
	HERO_COMPOSER_PRESETS,
	HERO_COMPOSER_PRESET_BLUE,
	HERO_COMPOSER_PRESET_CLAY,
	HERO_COMPOSER_PRESET_ROSE,
	heroComposerForPersona,
	defaultHeroComposerForPersona,
	normalizeHeroComposerAppearance
} from './hero-composer-appearance';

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

	it('resolves just the requested persona without mutating other preferences', () => {
		const prefs = { minako: { heroComposer: HERO_COMPOSER_PRESET_ROSE } };
		expect(heroComposerForPersona('minako', prefs)).toEqual(HERO_COMPOSER_PRESET_ROSE);
		expect(heroComposerForPersona('souma', prefs)).toEqual(HERO_COMPOSER_PRESET_BLUE);
		expect(Object.keys(prefs)).toEqual(['minako']);
	});
});
