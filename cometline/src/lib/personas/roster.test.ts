import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CustomPersona } from '#lib/types.js';
import { defaultFaceShape } from './face-token';
import {
	builtinSoulFilename,
	createPersonaRoster,
	DEFAULT_PERSONA_ID,
	isBuiltinPersonaId,
	normalizeCustomPersonas,
	type Persona
} from './roster';

const ORB_JOB = 'Keeps the roster, and hands work out only when another job matches';
const NOVA_FACE = `f:${defaultFaceShape('nova')}:cobalt`;

function row(id: string, fields: Partial<CustomPersona> = {}): CustomPersona {
	return {
		id,
		name: id.toUpperCase(),
		avatarPath: '',
		avatarToken: '',
		job: '',
		soulPath: `/personas/${id}/SOUL.md`,
		createdAt: 1,
		...fields
	};
}

const ids = (personas: readonly Persona[]) => personas.map((persona) => persona.id);

describe('roster membership and addressable spaces', () => {
	it.each([
		{ name: 'no saved rows', saved: [], members: ['orb'], spaces: ['orb', 'minako', 'souma'] },
		{
			name: 'a custom row',
			saved: ['nova'],
			members: ['orb', 'nova'],
			spaces: ['orb', 'minako', 'souma', 'nova']
		},
		{
			name: 'installed catalog personas keep saved order among members',
			saved: ['nova', 'souma', 'minako'],
			members: ['orb', 'nova', 'souma', 'minako'],
			spaces: ['orb', 'minako', 'souma', 'nova']
		},
		{
			name: 'an orb override stays first',
			saved: ['nova', 'orb'],
			members: ['orb', 'nova'],
			spaces: ['orb', 'minako', 'souma', 'nova']
		},
		{
			name: 'duplicate rows count once',
			saved: ['nova', 'nova'],
			members: ['orb', 'nova'],
			spaces: ['orb', 'minako', 'souma', 'nova']
		}
	])('$name', ({ saved, members, spaces }) => {
		const roster = createPersonaRoster(saved.map((id) => row(id)));
		expect(ids(roster.members)).toEqual(members);
		expect(ids(roster.spaces)).toEqual(spaces);
	});

	it.each([
		{ id: 'orb', member: true, space: true, resolved: 'orb' },
		{ id: 'minako', member: false, space: true, resolved: 'minako' },
		{ id: 'souma', member: true, space: true, resolved: 'souma' },
		{ id: 'nova', member: true, space: true, resolved: 'nova' },
		{ id: 'ghost', member: false, space: false, resolved: 'orb' },
		{ id: 'constructor', member: false, space: false, resolved: 'orb' },
		{ id: 'Nova', member: false, space: false, resolved: 'orb' },
		{ id: '', member: false, space: false, resolved: 'orb' },
		{ id: undefined, member: false, space: false, resolved: 'orb' },
		{ id: 42, member: false, space: false, resolved: 'orb' }
	])('looks up $id', ({ id, member, space, resolved }) => {
		const roster = createPersonaRoster([row('souma'), row('nova')]);
		expect(roster.findMember(id)?.id).toBe(member ? id : undefined);
		expect(roster.findSpace(id)?.id).toBe(space ? id : undefined);
		expect(roster.resolveSpace(id).id).toBe(resolved);
	});

	it('treats missing rows as an empty roster', () => {
		expect(ids(createPersonaRoster(undefined).members)).toEqual([DEFAULT_PERSONA_ID]);
	});

	it('keeps the first of two rows with one id', () => {
		const roster = createPersonaRoster([
			row('nova', { name: 'A' }),
			row('nova', { name: 'B' })
		]);
		expect(roster.findMember('nova')?.name).toBe('A');
	});
});

describe('complete personas', () => {
	it.each<{
		name: string;
		id: string;
		saved?: CustomPersona;
		want: Omit<Persona, 'id' | 'saved'>;
	}>([
		{
			name: 'shipped orb',
			id: 'orb',
			want: {
				name: 'Orb',
				job: ORB_JOB,
				avatarToken: 'f:circle:cobalt',
				canDelete: false,
				canReset: true,
				canInstall: false
			}
		},
		{
			name: 'edited orb',
			id: 'orb',
			saved: row('orb', { name: 'Boss', job: '', avatarToken: '🌙' }),
			want: {
				name: 'Boss',
				job: '',
				avatarToken: '🌙',
				canDelete: false,
				canReset: true,
				canInstall: false
			}
		},
		{
			name: 'orb override without a job or avatar',
			id: 'orb',
			saved: row('orb', { name: 'Orb', job: undefined }),
			want: {
				name: 'Orb',
				job: '',
				avatarToken: 'f:circle:cobalt',
				canDelete: false,
				canReset: true,
				canInstall: false
			}
		},
		{
			name: 'uninstalled minako',
			id: 'minako',
			want: {
				name: 'Minako',
				job: '',
				avatarToken: 'f:minako:cobalt',
				canDelete: false,
				canReset: false,
				canInstall: true
			}
		},
		{
			name: 'uninstalled souma',
			id: 'souma',
			want: {
				name: 'Souma',
				job: '',
				avatarToken: 'f:souma:cobalt',
				canDelete: false,
				canReset: false,
				canInstall: true
			}
		},
		{
			name: 'installed souma without an avatar',
			id: 'souma',
			saved: row('souma', { name: 'Ren', job: 'Review' }),
			want: {
				name: 'Ren',
				job: 'Review',
				avatarToken: 'f:souma:cobalt',
				canDelete: true,
				canReset: false,
				canInstall: false
			}
		},
		{
			name: 'installed minako with an uploaded image',
			id: 'minako',
			saved: row('minako', { name: 'Minako', avatarPath: '/a.png' }),
			want: {
				name: 'Minako',
				job: '',
				avatarToken: '',
				canDelete: true,
				canReset: false,
				canInstall: false
			}
		},
		{
			name: 'custom persona without an avatar',
			id: 'nova',
			saved: row('nova', { name: 'Nova', job: 'Notes' }),
			want: {
				name: 'Nova',
				job: 'Notes',
				avatarToken: NOVA_FACE,
				canDelete: true,
				canReset: false,
				canInstall: false
			}
		},
		{
			name: 'custom persona whose token wins over an image',
			id: 'nova',
			saved: row('nova', { name: 'Nova', avatarToken: '✦', avatarPath: '/a.png' }),
			want: {
				name: 'Nova',
				job: '',
				avatarToken: '✦',
				canDelete: true,
				canReset: false,
				canInstall: false
			}
		}
	])('$name', ({ id, saved, want }) => {
		const roster = createPersonaRoster(saved ? [saved] : []);
		expect(roster.findSpace(id)).toEqual({ id, ...want, ...(saved ? { saved } : {}) });
	});
});

describe('built-in personas', () => {
	it.each([
		{ id: 'orb', builtin: true, soul: 'SOUL_ORB.md' },
		{ id: 'minako', builtin: true, soul: 'SOUL.md' },
		{ id: 'souma', builtin: true, soul: 'SOUL_MAN.md' },
		{ id: 'nova', builtin: false, soul: 'SOUL.md' },
		{ id: undefined, builtin: false, soul: 'SOUL.md' }
	])('$id', ({ id, builtin, soul }) => {
		expect(isBuiltinPersonaId(id)).toBe(builtin);
		expect(builtinSoulFilename(id)).toBe(soul);
	});
});

describe('normalizeCustomPersonas', () => {
	it.each([
		{ name: 'a non-array', input: {}, want: [] },
		{ name: 'a non-object row', input: [null, 'nova'], want: [] },
		{ name: 'a row without a soul path', input: [row('nova', { soulPath: '' })], want: [] },
		{
			name: 'an invalid avatar token',
			input: [row('nova', { avatarToken: 'f:nope:nope' })],
			want: [row('nova')]
		},
		{
			name: 'missing optional fields',
			input: [
				{ id: ' nova ', name: ' NOVA ', soulPath: '/personas/nova/SOUL.md', createdAt: 1 }
			],
			want: [row('nova')]
		}
	])('$name', ({ input, want }) => {
		expect(normalizeCustomPersonas(input)).toEqual(want);
	});
});

describe('fixture shared with CometMind config.People', () => {
	const cases = JSON.parse(
		readFileSync(
			resolve(process.cwd(), '../cometmind/internal/config/testdata/persona-roster.json'),
			'utf8'
		)
	) as { name: string; saved: unknown; members: { id: string; name: string; job: string }[] }[];

	it('has cases', () => {
		expect(cases.length).toBeGreaterThan(0);
	});

	it.each(cases)('$name', ({ saved, members }) => {
		const roster = createPersonaRoster(normalizeCustomPersonas(saved));
		expect(roster.members.map(({ id, name, job }) => ({ id, name, job }))).toEqual(members);
	});
});
