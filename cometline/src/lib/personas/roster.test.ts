import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { toPersonaSnapshot } from '#lib/client/personas.js';
import { defaultFaceShape, sanitizeAvatarToken } from './face-token';
import { createPersonaRoster, isRosterLoaded, placeholderRoster } from './roster';
import { rosterWith } from './roster.test-helper';

const fixture = (name: string) =>
	JSON.parse(
		readFileSync(resolve(process.cwd(), '../cometmind/internal/persona/testdata', name), 'utf8')
	);

describe('roster view', () => {
	it('starts from the roster CometMind serves on a fresh runtime', () => {
		const served = toPersonaSnapshot(fixture('default-roster.json'));
		expect(isRosterLoaded(served)).toBe(true);
		expect(isRosterLoaded(placeholderRoster())).toBe(false);
		expect({ ...placeholderRoster(), revision: 0 }).toEqual(served);
	});

	it('indexes the members and spaces it was given', () => {
		const roster = createPersonaRoster(rosterWith([{ id: 'souma' }, { id: 'nova' }]));
		expect(roster.members.map((p) => p.id)).toEqual(['orb', 'souma', 'nova']);
		expect(roster.findMember('minako')).toBeUndefined();
		expect(roster.findSpace('minako')?.id).toBe('minako');
		expect(roster.findMember('nova')).toBe(roster.findSpace('nova'));
		for (const id of ['ghost', 'constructor', 'Nova', '', undefined, 42]) {
			expect(roster.findSpace(id)).toBeUndefined();
			expect(roster.resolveSpace(id).id).toBe('orb');
		}
	});
});

describe('avatar tokens shared with CometMind', () => {
	const { tokens, seeds } = fixture('avatar-tokens.json') as {
		tokens: Record<string, string>;
		seeds: Record<string, string>;
	};
	it.each(Object.entries(tokens))('stores %j as %j', (token, stored) => {
		expect(sanitizeAvatarToken(token)).toBe(stored);
	});
	it.each(Object.entries(seeds))('seeds %j with %s', (seed, shape) => {
		expect(defaultFaceShape(seed)).toBe(shape);
	});
});
