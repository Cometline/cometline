import type { PersonaPreferences } from '#lib/types.js';
import { defaultFaceShape } from './face-token';
import { placeholderRoster, type Persona, type PersonaSnapshot } from './roster';

export type SavedRow = Partial<Persona> & { id: string };

/** A saved persona as CometMind would serve it. */
export function savedPersona(row: SavedRow): Persona {
	const builtin = placeholderRoster().spaces.find((p) => p.id === row.id);
	const image = Boolean(row.avatarRevision) && !row.avatarToken;
	const permanent = row.id === 'orb';
	return {
		name: builtin?.name ?? row.id,
		job: '',
		avatarRevision: '',
		canDelete: !permanent,
		canReset: permanent,
		canInstall: false,
		...(builtin ? { builtin: true } : {}),
		createdAt: 1,
		...row,
		saved: true,
		avatarToken: image
			? ''
			: row.avatarToken || builtin?.avatarToken || `f:${defaultFaceShape(row.id)}:cobalt`
	};
}

let revision = 0;

/** A roster snapshot holding the given saved personas. */
export function rosterWith(
	rows: SavedRow[],
	preferences: Record<string, PersonaPreferences> = {}
): PersonaSnapshot {
	const base = placeholderRoster();
	const saved = rows.map(savedPersona);
	const find = (id: string) => saved.find((p) => p.id === id);
	return {
		revision: ++revision,
		defaultId: 'orb',
		members: [find('orb') ?? base.members[0]!, ...saved.filter((p) => p.id !== 'orb')],
		spaces: [
			...base.spaces.map((p) => find(p.id) ?? p),
			...saved.filter((p) => !base.spaces.some((b) => b.id === p.id))
		],
		preferences
	};
}
