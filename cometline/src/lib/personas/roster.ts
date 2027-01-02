// Who counts as a persona and what they look like. Electron and the renderer
// share this module, so it must not import renderer-only code.
import type { CustomPersona } from '../types.js';
import { defaultFaceShape, sanitizeAvatarToken } from './face-token.js';

export const DEFAULT_PERSONA_ID = 'orb';

interface Builtin {
	id: string;
	name: string;
	job: string;
	avatarToken: string;
	soulFilename: string;
	/** Always a member of the roster. Other built-ins are installed from the catalog. */
	permanent: boolean;
}

const ORB: Builtin = {
	id: DEFAULT_PERSONA_ID,
	name: 'Orb',
	job: 'Keeps the roster, and hands work out only when another job matches',
	avatarToken: 'f:circle:cobalt',
	soulFilename: 'SOUL_ORB.md',
	permanent: true
};

// Sessions created before persona spaces belong to Minako.
const MINAKO: Builtin = {
	id: 'minako',
	name: 'Minako',
	job: '',
	avatarToken: 'f:minako:cobalt',
	soulFilename: 'SOUL.md',
	permanent: false
};

const BUILTINS: readonly Builtin[] = [
	ORB,
	MINAKO,
	{
		id: 'souma',
		name: 'Souma',
		job: '',
		avatarToken: 'f:souma:cobalt',
		soulFilename: 'SOUL_MAN.md',
		permanent: false
	}
];

export interface Persona {
	readonly id: string;
	readonly name: string;
	readonly job: string;
	/** Face or glyph token. Empty when the persona uses an uploaded image. */
	readonly avatarToken: string;
	readonly canDelete: boolean;
	readonly canReset: boolean;
	readonly canInstall: boolean;
	/** The stored row behind this persona, if the user saved one. */
	readonly saved?: CustomPersona;
}

export interface PersonaRoster<P extends Persona = Persona> {
	/** Roster membership: Orb, then saved rows. These are the people the app offers. */
	readonly members: readonly P[];
	/**
	 * Addressable spaces: every built-in, then saved rows. A built-in that is not
	 * installed still owns its legacy sessions.
	 */
	readonly spaces: readonly P[];
	findMember(id: unknown): P | undefined;
	findSpace(id: unknown): P | undefined;
	/** The addressable space for `id`, or Orb when `id` is unknown. */
	resolveSpace(id: unknown): P;
}

function completePersona(id: string, builtin: Builtin | undefined, saved?: CustomPersona): Persona {
	const permanent = builtin?.permanent ?? false;
	const member = permanent || saved !== undefined;
	return {
		id,
		name: saved ? saved.name : (builtin?.name ?? id),
		job: saved ? (saved.job ?? '') : (builtin?.job ?? ''),
		avatarToken:
			saved?.avatarToken || saved?.avatarPath
				? (saved.avatarToken ?? '')
				: (builtin?.avatarToken ?? `f:${defaultFaceShape(id)}:cobalt`),
		canDelete: member && !permanent,
		canReset: permanent,
		canInstall: builtin !== undefined && !member,
		...(saved ? { saved } : {})
	};
}

/** `present` lets the renderer attach view state to each persona once. */
export function createPersonaRoster<P extends Persona = Persona>(
	rows: readonly CustomPersona[] | undefined = [],
	present: (persona: Persona) => P = (persona) => persona as P
): PersonaRoster<P> {
	const saved = new Map<string, CustomPersona>();
	for (const row of rows ?? []) {
		if (!saved.has(row.id)) saved.set(row.id, row);
	}

	const spaces = new Map<string, P>();
	const members = new Map<string, P>();
	for (const builtin of BUILTINS) {
		const row = saved.get(builtin.id);
		spaces.set(builtin.id, present(completePersona(builtin.id, builtin, row)));
		if (builtin.permanent) members.set(builtin.id, spaces.get(builtin.id)!);
	}
	for (const [id, row] of saved) {
		const persona = spaces.get(id) ?? present(completePersona(id, undefined, row));
		spaces.set(id, persona);
		members.set(id, persona);
	}

	const find = (group: Map<string, P>, id: unknown) =>
		typeof id === 'string' ? group.get(id) : undefined;
	const fallback = spaces.get(DEFAULT_PERSONA_ID)!;

	return {
		members: [...members.values()],
		spaces: [...spaces.values()],
		findMember: (id) => find(members, id),
		findSpace: (id) => find(spaces, id),
		resolveSpace: (id) => find(spaces, id) ?? fallback
	};
}

export function isBuiltinPersonaId(id: unknown): boolean {
	return BUILTINS.some((builtin) => builtin.id === id);
}

/** The shipped SOUL file for a built-in. Unknown ids read Minako's legacy file. */
export function builtinSoulFilename(id: unknown): string {
	return (BUILTINS.find((builtin) => builtin.id === id) ?? MINAKO).soulFilename;
}

function normalizeCustomPersona(value: unknown): CustomPersona | null {
	if (!value || typeof value !== 'object') return null;
	const raw = value as Record<string, unknown>;
	const id = typeof raw.id === 'string' ? raw.id.trim() : '';
	const name = typeof raw.name === 'string' ? raw.name.trim() : '';
	const avatarPath = typeof raw.avatarPath === 'string' ? raw.avatarPath : '';
	const avatarToken = sanitizeAvatarToken(raw.avatarToken);
	const job = typeof raw.job === 'string' ? raw.job : '';
	const soulPath = typeof raw.soulPath === 'string' ? raw.soulPath : '';
	const createdAt = typeof raw.createdAt === 'number' ? raw.createdAt : Date.now();
	if (!id || !name || !soulPath) return null;
	return { id, name, avatarPath, avatarToken, job, soulPath, createdAt };
}

export function normalizeCustomPersonas(value: unknown): CustomPersona[] {
	if (!Array.isArray(value)) return [];
	const result: CustomPersona[] = [];
	for (const item of value) {
		const persona = normalizeCustomPersona(item);
		if (persona) result.push(persona);
	}
	return result;
}
