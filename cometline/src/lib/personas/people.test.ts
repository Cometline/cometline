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
			'Souma',
			'Nova'
		]);
		expect(filterPersonaChoices(choices, 'minako', 'sou').map((item) => item.id)).toEqual([
			'souma'
		]);
	});

	it('splits hash mentions into persona chips', () => {
		const choices = listPersonaChoices([]);
		expect(splitPersonaMentions('#Souma hihi', choices)).toEqual([
			{ kind: 'persona', text: '#Souma', choice: { id: 'souma', name: 'Souma' } },
			{ kind: 'text', text: ' hihi' }
		]);
	});
});
