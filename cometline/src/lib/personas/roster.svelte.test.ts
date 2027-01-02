// @vitest-environment jsdom
import { flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import type { CustomPersona } from '#lib/types.js';
import { personaRoster } from './roster.svelte';

const dataUrl = 'data:image/png;base64,YQ==';

function row(id: string, fields: Partial<CustomPersona> = {}): CustomPersona {
	return {
		id,
		name: 'Nova',
		avatarPath: '',
		avatarToken: '',
		soulPath: '/SOUL.md',
		createdAt: 1,
		...fields
	};
}

function install(custom: CustomPersona[], personaId = 'orb') {
	settingsStore.settings.app.personas = { custom };
	settingsStore.settings.app.personaId = personaId;
}

afterEach(() => {
	vi.unstubAllGlobals();
	install([]);
});

describe('persona roster view', () => {
	it('follows the saved rows and the selected persona', () => {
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

	it('applies both membership rules to the current settings', () => {
		install([row('nova')], 'minako');
		expect(personaRoster.current.id).toBe('minako');
		expect(personaRoster.spaces.map((p) => p.id)).toEqual(['orb', 'minako', 'souma', 'nova']);
		expect(personaRoster.findMember('minako')).toBeUndefined();
		expect(personaRoster.findSpace('minako')?.name).toBe('Minako');
		expect(personaRoster.findSpace('ghost')).toBeUndefined();
		expect(personaRoster.resolveSpace('ghost').id).toBe('orb');
	});

	it('presents rows passed in by a component', () => {
		const view = personaRoster.forRows([row('souma', { name: 'Ren' })]);
		expect(view.findMember('souma')?.name).toBe('Ren');
		expect(personaRoster.findMember('souma')).toBeUndefined();
	});

	it.each([
		{ name: 'a token', fields: { avatarToken: '🌙' } },
		{ name: 'no avatar', fields: {} },
		{ name: 'a token beside an image', fields: { avatarToken: '🌙', avatarPath: '/a.png' } }
	])('reads no file for $name', ({ fields }) => {
		const readPersonaAvatar = vi.fn();
		vi.stubGlobal('electronAPI', { readPersonaAvatar });
		install([row('souma', fields)]);
		const persona = personaRoster.resolveSpace('souma');
		expect(persona.hasImageAvatar).toBe(false);
		expect(persona.avatarSrc).toBe('');
		expect(readPersonaAvatar).not.toHaveBeenCalled();
	});

	it('loads an uploaded image once on demand and again after invalidation', async () => {
		const readPersonaAvatar = vi.fn().mockResolvedValue({ ok: true, dataUrl });
		vi.stubGlobal('electronAPI', { readPersonaAvatar });
		install([row('reader', { avatarPath: '/a.png' })]);
		const persona = personaRoster.resolveSpace('reader');
		expect(persona.hasImageAvatar).toBe(true);
		expect(readPersonaAvatar).not.toHaveBeenCalled();

		expect(persona.avatarSrc).toBe('');
		expect(persona.avatarSrc).toBe('');
		await vi.waitFor(() => expect(persona.avatarSrc).toBe(dataUrl));
		expect(readPersonaAvatar).toHaveBeenCalledTimes(1);

		personaRoster.invalidateAvatar('reader');
		expect(persona.avatarSrc).toBe('');
		await vi.waitFor(() => expect(persona.avatarSrc).toBe(dataUrl));
		expect(readPersonaAvatar).toHaveBeenCalledTimes(2);
		personaRoster.invalidateAvatar('reader');
	});
});
