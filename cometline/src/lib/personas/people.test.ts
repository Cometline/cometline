import { describe, expect, it } from 'vitest';
import { filterPersonaChoices, splitPersonaMentions } from './people';

describe('persona picker choices', () => {
	it('lists other people and filters by name', () => {
		const choices = [
			{ id: 'orb', name: 'Orb' },
			{ id: 'nova', name: 'Nova' }
		];
		expect(filterPersonaChoices(choices, 'minako', '').map((item) => item.name)).toEqual([
			'Orb',
			'Nova'
		]);
		expect(filterPersonaChoices(choices, 'orb', 'nov').map((item) => item.id)).toEqual([
			'nova'
		]);
	});

	it('splits hash mentions into persona chips', () => {
		const choices = [
			{ id: 'orb', name: 'Orb' },
			{ id: 'souma', name: 'Souma' }
		];
		expect(splitPersonaMentions('#Souma hihi', choices)).toEqual([
			{ kind: 'persona', text: '#Souma', choice: { id: 'souma', name: 'Souma' } },
			{ kind: 'text', text: ' hihi' }
		]);
	});
});
