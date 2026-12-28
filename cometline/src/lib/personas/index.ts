import type { CustomPersona } from '#lib/types.js';
import { sanitizeAvatarToken } from './face-token';
import {
	BUILTIN_PERSONAS,
	DEFAULT_PERSONA_ID,
	isBuiltinPersonaId,
	builtinFaceToken,
	builtinPersonaAvatarSrc,
	builtinPersonaAvatarSrcset,
	builtinPersonaSoulFilename,
	ORB_FACE_TOKEN,
	ORB_JOB,
	type BuiltinPersonaId,
	type BuiltinPersona
} from './builtins';

export {
	BUILTIN_PERSONAS,
	DEFAULT_PERSONA_ID,
	isBuiltinPersonaId,
	builtinFaceToken,
	builtinPersonaAvatarSrc,
	builtinPersonaAvatarSrcset,
	builtinPersonaSoulFilename,
	ORB_FACE_TOKEN,
	ORB_JOB
};
export type { BuiltinPersonaId, BuiltinPersona, CustomPersona };

export type ResolvedPersona =
	| { kind: 'builtin'; id: BuiltinPersonaId; label: string }
	| { kind: 'custom'; id: string; label: string; persona: CustomPersona };

export function resolvePersona(
	personaId: string | undefined,
	customPersonas: CustomPersona[] | undefined
): ResolvedPersona {
	const custom = customPersonas?.find((persona) => persona.id === personaId);
	if (custom) {
		return { kind: 'custom', id: custom.id, label: custom.name, persona: custom };
	}
	if (isBuiltinPersonaId(personaId)) {
		const builtin = BUILTIN_PERSONAS.find((persona) => persona.id === personaId)!;
		return { kind: 'builtin', id: builtin.id, label: builtin.label };
	}
	return { kind: 'builtin', id: DEFAULT_PERSONA_ID, label: 'Orb' };
}

export function personaAvatarToken(
	resolved: ResolvedPersona,
	overrides: CustomPersona[] | undefined = undefined
): string {
	const saved =
		resolved.kind === 'custom'
			? resolved.persona
			: overrides?.find((persona) => persona.id === resolved.id);
	if (saved?.avatarToken || saved?.avatarPath) return saved.avatarToken;
	return isBuiltinPersonaId(resolved.id) ? builtinFaceToken(resolved.id) : '';
}

export function personaAvatarSrc(resolved: ResolvedPersona, size: 96 | 192 | 384 = 192): string {
	if (isBuiltinPersonaId(resolved.id) && personaAvatarToken(resolved).startsWith('f:')) return '';
	return builtinPersonaAvatarSrc(isBuiltinPersonaId(resolved.id) ? resolved.id : 'minako', size);
}

export function personaAvatarSrcset(resolved: ResolvedPersona): string {
	if (isBuiltinPersonaId(resolved.id) && personaAvatarToken(resolved).startsWith('f:')) return '';
	return builtinPersonaAvatarSrcset(isBuiltinPersonaId(resolved.id) ? resolved.id : 'minako');
}

export function normalizeCustomPersona(value: unknown): CustomPersona | null {
	if (!value || typeof value !== 'object') return null;
	const raw = value as Record<string, unknown>;
	const id = typeof raw.id === 'string' ? raw.id.trim() : '';
	const name = typeof raw.name === 'string' ? raw.name.trim() : '';
	const avatarPath = typeof raw.avatarPath === 'string' ? raw.avatarPath : '';
	const avatarToken = sanitizeAvatarToken(raw.avatarToken);
	const job = typeof raw.job === 'string' ? raw.job.trim() : '';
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

export function normalizePersonaId(
	value: unknown,
	customPersonas: CustomPersona[] | undefined
): string {
	if (isBuiltinPersonaId(value)) return value;
	if (typeof value === 'string' && (customPersonas ?? []).some((p) => p.id === value)) {
		return value;
	}
	return DEFAULT_PERSONA_ID;
}
