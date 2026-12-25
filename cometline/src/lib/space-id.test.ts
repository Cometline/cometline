// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { defaultSettings } from '#lib/features/settings/schema.js';
import { foreground } from '#lib/stores/foreground.svelte.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { spaceTint } from './space-id';

afterEach(() => {
	foreground.id = 'minako';
	settingsStore.apply(defaultSettings());
});

describe('spaceTint', () => {
	it('follows the live hero composer glow for the active space', () => {
		expect(spaceTint('minako', settingsStore.settings.appearance)).toBe(
			'var(--hero-composer-glow-color)'
		);
	});

	it('uses the stored glow color for a space that is not in front', () => {
		expect(spaceTint('souma', settingsStore.settings.appearance)).toBe('#64b6f4');
	});
});
