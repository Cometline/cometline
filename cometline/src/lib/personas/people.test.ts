import { describe, expect, it } from 'vitest';
import { filterPersonaChoices, listPersonaChoices } from './people';

describe('persona picker choices', () => {
	it('lists other people and filters by name', () => {
		const choices = listPersonaChoices([
			{
				id: 'nova',
				name: 'Nova',
				avatarPath: '',
				avatarToken: '',
				soulPath: '/nova',
				createdAt: 0
			}
		]);
		expect(filterPersonaChoices(choices, 'minako', '').map((item) => item.name)).toEqual([
			'Souma',
			'Nova'
		]);
		expect(filterPersonaChoices(choices, 'minako', 'sou').map((item) => item.id)).toEqual(['souma']);
	});
});
