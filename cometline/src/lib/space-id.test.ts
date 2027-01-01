// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { defaultSettings } from '#lib/features/settings/schema.js';
import { foreground } from '#lib/stores/foreground.svelte.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { spaceTint } from './space-id';

afterEach(() => {
	foreground.id = 'orb';
	settingsStore.apply(defaultSettings());
});

describe('spaceTint', () => {
	it('follows the live hero composer glow for the active space', () => {
		expect(spaceTint('orb', settingsStore.settings.app.personas)).toBe(
			'var(--hero-composer-glow-color)'
		);
	});

	it('uses the stored glow color for a space that is not in front', () => {
		expect(spaceTint('souma', settingsStore.settings.app.personas)).toBe('#64b6f4');
	});
});
