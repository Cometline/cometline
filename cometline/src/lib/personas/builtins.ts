export type BuiltinPersonaId = 'orb' | 'minako' | 'souma';

export interface BuiltinPersona {
	id: BuiltinPersonaId;
	label: string;
	soulFilename: string;
}

export const DEFAULT_PERSONA_ID: BuiltinPersonaId = 'orb';

export const BUILTIN_PERSONAS: BuiltinPersona[] = [
	{ id: 'orb', label: 'Orb', soulFilename: 'SOUL_ORB.md' },
	{ id: 'minako', label: 'Minako', soulFilename: 'SOUL.md' },
	{ id: 'souma', label: 'Souma', soulFilename: 'SOUL_MAN.md' }
];

const VALID_BUILTIN_PERSONA_IDS = new Set<BuiltinPersonaId>(
	BUILTIN_PERSONAS.map((persona) => persona.id)
);

export function isBuiltinPersonaId(value: unknown): value is BuiltinPersonaId {
	return typeof value === 'string' && VALID_BUILTIN_PERSONA_IDS.has(value as BuiltinPersonaId);
}

export const ORB_FACE_TOKEN = 'f:circle:cobalt';
export const MINAKO_FACE_TOKEN = 'f:minako:cobalt';
export const SOUMA_FACE_TOKEN = 'f:souma:cobalt';
export const ORB_JOB = 'Keeps the roster, and hands work out only when another job matches';

export function builtinPersonaFaceToken(id: BuiltinPersonaId): string {
	if (id === 'souma') return SOUMA_FACE_TOKEN;
	if (id === 'minako') return MINAKO_FACE_TOKEN;
	return ORB_FACE_TOKEN;
}

export function builtinPersonaAvatarSrc(id: BuiltinPersonaId, size: 96 | 192 | 384 = 192): string {
	const suffix = id === 'souma' ? '_man' : '';
	return `/project_avatar${suffix}_${size}.png`;
}

export function builtinPersonaAvatarSrcset(id: BuiltinPersonaId): string {
	return ([96, 192, 384] as const)
		.map((size) => `${builtinPersonaAvatarSrc(id, size)} ${size}w`)
		.join(', ');
}

export function builtinPersonaSoulFilename(id: BuiltinPersonaId): string {
	if (id === 'souma') return 'SOUL_MAN.md';
	if (id === 'orb') return 'SOUL_ORB.md';
	return 'SOUL.md';
}
