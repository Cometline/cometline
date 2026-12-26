// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'vitest';
import ComposerPersonaMenu from './ComposerPersonaMenu.svelte';
import { createComposerPersonasController } from '#lib/features/composer/composer-personas.svelte.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';

afterEach(() => {
	cleanup();
	settingsStore.settings.app.personaId = 'orb';
	settingsStore.settings.app.personas.custom = [];
});

describe('ComposerPersonaMenu', () => {
	it('lists other people for a hash query', async () => {
		const personas = createComposerPersonasController({
			getInput: () => null,
			getMenuRef: () => null
		});
		settingsStore.settings.app.personas.custom = [
			{
				id: 'souma',
				name: 'Souma',
				avatarPath: '',
				avatarToken: '',
				soulPath: '/souma.md',
				createdAt: 0
			}
		];
		personas.onPersonaQuery({ query: 'sou', active: true });
		const { getByRole, queryByText } = render(ComposerPersonaMenu, { personas });
		expect(getByRole('listbox', { name: 'People' })).toBeTruthy();
		expect(getByRole('option', { name: 'Souma' })).toBeTruthy();
		expect(queryByText('Orb')).toBeNull();
	});
});
