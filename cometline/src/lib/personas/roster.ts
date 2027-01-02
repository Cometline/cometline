// A view over the roster CometMind serves. CometMind decides membership,
// defaults, and what each persona allows; this module only indexes its answer.
import type { PersonaPreferences } from '../types.js';

export const DEFAULT_PERSONA_ID = 'orb';

export interface Persona {
	readonly id: string;
	readonly name: string;
	readonly job: string;
	/** Face or glyph token. Empty when the persona uses an uploaded image. */
	readonly avatarToken: string;
	/** Changes with the uploaded image. Empty when there is none. */
	readonly avatarRevision: string;
	readonly canDelete: boolean;
	readonly canReset: boolean;
	readonly canInstall: boolean;
	/** Whether the persona ships with CometMind. */
	readonly builtin?: boolean;
	/** Whether the user stored a profile for this persona. */
	readonly saved: boolean;
	readonly createdAt: number;
}

export interface PersonaSnapshot {
	/** Grows with every write on the runtime. -1 until the first answer arrives. */
	revision: number;
	defaultId: string;
	/** The people the app offers. */
	members: Persona[];
	/** Every addressable space, including built-ins that are not installed. */
	spaces: Persona[];
	preferences?: Record<string, PersonaPreferences>;
}

function placeholder(id: string, name: string, job: string, avatarToken: string): Persona {
	const permanent = id === DEFAULT_PERSONA_ID;
	return {
		id,
		name,
		job,
		avatarToken,
		avatarRevision: '',
		canDelete: false,
		canReset: permanent,
		canInstall: !permanent,
		builtin: true,
		saved: false,
		createdAt: 0
	};
}

/**
 * What to draw before CometMind answers. roster.test.ts checks it against
 * cometmind/internal/persona/testdata/default-roster.json.
 */
export function placeholderRoster(): PersonaSnapshot {
	const orb = placeholder(
		DEFAULT_PERSONA_ID,
		'Orb',
		'Hands work out only when another job matches',
		'f:circle:cobalt'
	);
	return {
		revision: -1,
		defaultId: DEFAULT_PERSONA_ID,
		members: [orb],
		spaces: [
			orb,
			placeholder('minako', 'Minako', '', 'f:minako:cobalt'),
			placeholder('souma', 'Souma', '', 'f:souma:cobalt')
		],
		preferences: {}
	};
}

export function isRosterLoaded(snapshot: PersonaSnapshot | undefined): boolean {
	return (snapshot?.revision ?? -1) >= 0;
}

export interface PersonaRoster<P extends Persona = Persona> {
	readonly members: readonly P[];
	readonly spaces: readonly P[];
	findMember(id: unknown): P | undefined;
	findSpace(id: unknown): P | undefined;
	/** The addressable space for `id`, or the default space when `id` is unknown. */
	resolveSpace(id: unknown): P;
}

/** `present` lets the renderer attach view state to each persona once. */
export function createPersonaRoster<P extends Persona = Persona>(
	snapshot: PersonaSnapshot | undefined = undefined,
	present: (persona: Persona) => P = (persona) => persona as P
): PersonaRoster<P> {
	const source = snapshot?.spaces?.length ? snapshot : placeholderRoster();
	const spaces = new Map<string, P>();
	for (const persona of source.spaces) spaces.set(persona.id, present(persona));
	const members = new Map<string, P>();
	for (const persona of source.members) {
		members.set(persona.id, spaces.get(persona.id) ?? present(persona));
	}
	const find = (group: Map<string, P>, id: unknown) =>
		typeof id === 'string' ? group.get(id) : undefined;
	const fallback = spaces.get(source.defaultId) ?? [...spaces.values()][0]!;
	return {
		members: [...members.values()],
		spaces: [...spaces.values()],
		findMember: (id) => find(members, id),
		findSpace: (id) => find(spaces, id),
		resolveSpace: (id) => find(spaces, id) ?? fallback
	};
}
