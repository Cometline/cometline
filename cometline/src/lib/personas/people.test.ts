import { describe, expect, it } from 'vitest';
import { filterPersonaChoices, listPersonaChoices, splitPersonaMentions } from './people';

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
			'Orb',
			'Nova'
		]);
		expect(filterPersonaChoices(choices, 'orb', 'nov').map((item) => item.id)).toEqual([
			'nova'
		]);
	});

	it('splits hash mentions into persona chips', () => {
		const choices = listPersonaChoices([
			{
				id: 'souma',
				name: 'Souma',
				avatarPath: '',
				avatarToken: '',
				soulPath: '/souma',
				createdAt: 0
			}
		]);
		expect(splitPersonaMentions('#Souma hihi', choices)).toEqual([
			{ kind: 'persona', text: '#Souma', choice: { id: 'souma', name: 'Souma' } },
			{ kind: 'text', text: ' hihi' }
		]);
	});
});
