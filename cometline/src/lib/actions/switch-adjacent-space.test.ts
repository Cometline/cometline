import { rosterWith } from '#lib/personas/roster.test-helper.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { foreground } from '#lib/stores/foreground.svelte.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { switchAdjacentSpace } from './switch-adjacent-space';

vi.mock('./switch-space', () => ({
	activeSpaceId: () => foreground.id,
	switchSpace: vi.fn()
}));

import { switchSpace } from './switch-space';

describe('switchAdjacentSpace', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		foreground.id = 'orb';
		settingsStore.apply({
			...settingsStore.settings,
			app: {
				...settingsStore.settings.app,
				personas: rosterWith([
					{
						id: 'souma',
						name: 'Souma',
						avatarToken: '',
						createdAt: 0
					},
					{
						id: 'nova',
						name: 'Nova',
						avatarToken: '',
						createdAt: 1
					}
				])
			}
		});
	});

	it('moves to the next listed space', () => {
		switchAdjacentSpace('next');
		expect(switchSpace).toHaveBeenCalledWith('souma');
	});

	it('moves from Souma to the custom persona', () => {
		foreground.id = 'souma';
		switchAdjacentSpace('next');
		expect(switchSpace).toHaveBeenCalledWith('nova');
	});

	it('does not wrap past the last space', () => {
		foreground.id = 'nova';
		switchAdjacentSpace('next');
		expect(switchSpace).not.toHaveBeenCalled();
	});
});
