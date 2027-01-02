// @vitest-environment jsdom
import { flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { personaRoster } from './roster.svelte';
import { rosterWith, type SavedRow } from './roster.test-helper';

const getPersonaAvatar = vi.hoisted(() => vi.fn());
vi.mock('#lib/client/personas.js', () => ({ getPersonaAvatar }));

const dataUrl = 'data:image/png;base64,YQ==';
const row = (id: string, fields: Partial<SavedRow> = {}): SavedRow => ({
	id,
	name: 'Nova',
	...fields
});

function install(rows: SavedRow[], personaId = 'orb') {
	settingsStore.settings.app.personas = rosterWith(rows);
	settingsStore.settings.app.personaId = personaId;
}

afterEach(() => {
	getPersonaAvatar.mockReset();
	install([]);
});

describe('persona roster view', () => {
	it('follows the roster and the selected persona', () => {
		const seen: string[] = [];
		const cleanup = $effect.root(() => {
			$effect(() => {
				seen.push(
					`${personaRoster.current.name}|${personaRoster.members.map((p) => p.id).join(',')}`
				);
			});
		});
		flushSync();
		install([row('nova')], 'nova');
		flushSync();
		cleanup();
		expect(seen).toEqual(['Orb|orb', 'Nova|orb,nova']);
	});

	it('reads membership from the current roster', () => {
		install([row('nova')], 'minako');
		expect(personaRoster.current.id).toBe('minako');
		expect(personaRoster.spaces.map((p) => p.id)).toEqual(['orb', 'minako', 'souma', 'nova']);
		expect(personaRoster.findMember('minako')).toBeUndefined();
		expect(personaRoster.findSpace('minako')?.name).toBe('Minako');
		expect(personaRoster.findSpace('ghost')).toBeUndefined();
		expect(personaRoster.resolveSpace('ghost').id).toBe('orb');
	});

	it('presents a snapshot passed in by a component', () => {
		const view = personaRoster.forSnapshot(rosterWith([row('souma', { name: 'Ren' })]));
		expect(view.findMember('souma')?.name).toBe('Ren');
		expect(personaRoster.findMember('souma')).toBeUndefined();
	});

	it('reads no image for a token', () => {
		install([row('souma', { avatarToken: '🌙' })]);
		const persona = personaRoster.resolveSpace('souma');
		expect(persona.hasImageAvatar).toBe(false);
		expect(persona.avatarSrc).toBe('');
		expect(getPersonaAvatar).not.toHaveBeenCalled();
	});

	it('loads an uploaded image once on demand and again for a new revision', async () => {
		getPersonaAvatar.mockResolvedValue(dataUrl);
		install([row('reader', { avatarRevision: 'a' })]);
		const persona = personaRoster.resolveSpace('reader');
		expect(persona.hasImageAvatar).toBe(true);
		expect(getPersonaAvatar).not.toHaveBeenCalled();

		expect(persona.avatarSrc).toBe('');
		expect(persona.avatarSrc).toBe('');
		await vi.waitFor(() => expect(persona.avatarSrc).toBe(dataUrl));
		expect(getPersonaAvatar).toHaveBeenCalledTimes(1);

		install([row('reader', { avatarRevision: 'b' })]);
		const next = personaRoster.resolveSpace('reader');
		expect(next.avatarSrc).toBe('');
		await vi.waitFor(() => expect(next.avatarSrc).toBe(dataUrl));
		expect(getPersonaAvatar).toHaveBeenCalledTimes(2);
	});
});
