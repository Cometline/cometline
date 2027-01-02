import path from 'node:path';

import { sanitizeAvatarToken } from '../../../src/lib/personas/face-token.js';
import type { CustomPersona, ProviderSettings } from '../../../src/lib/types.js';

const BUILTIN_PERSONA_IDS = new Set(['orb', 'minako', 'souma']);

export function normalizePersonaSlug(value: unknown) {
	return String(value || '')
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 48);
}

export function isBuiltinPersonaId(personaId: unknown) {
	return BUILTIN_PERSONA_IDS.has(String(personaId || ''));
}

function builtinSoulFilename(personaId: unknown) {
	if (personaId === 'souma') return 'SOUL_MAN.md';
	if (personaId === 'orb') return 'SOUL_ORB.md';
	return 'SOUL.md';
}

/**
 * Stateless persona lookups. Settings persistence needs these before the
 * persona writer exists, so they never read settings themselves.
 */
export function createPersonaResolution(dependencies: {
	homedir: () => string;
	environment: Record<string, string | undefined>;
	builtinSoulDirectory: string;
}) {
	function expandHomePath(filePath: unknown) {
		const clean = String(filePath || '').trim();
		if (clean === '~') return dependencies.homedir();
		if (clean.startsWith(`~${path.sep}`) || clean.startsWith('~/')) {
			return path.join(dependencies.homedir(), clean.slice(2));
		}
		return clean;
	}

	function resolveBuiltinSoulPath(personaId: unknown = 'minako') {
		return path.join(dependencies.builtinSoulDirectory, builtinSoulFilename(personaId));
	}

	function normalizeCustomPersonaEntry(value: unknown): CustomPersona | null {
		if (!value || typeof value !== 'object') return null;
		const entry = value as Partial<CustomPersona>;
		const id = normalizePersonaSlug(entry.id);
		const name = String(entry.name || '').trim();
		const soulPath = path.resolve(expandHomePath(entry.soulPath));
		if (!id || !name || !soulPath) return null;
		const avatarPath = String(entry.avatarPath || '').trim()
			? path.resolve(expandHomePath(entry.avatarPath))
			: '';
		const avatarToken = sanitizeAvatarToken(entry.avatarToken);
		return {
			id,
			name,
			avatarPath,
			avatarToken,
			job: typeof entry.job === 'string' ? entry.job : '',
			soulPath,
			createdAt: Number.isFinite(entry.createdAt) ? Number(entry.createdAt) : Date.now()
		};
	}

	function customPersonasFromSettings(settings: unknown) {
		const custom = (settings as ProviderSettings | undefined)?.app?.personas?.custom;
		if (!Array.isArray(custom)) return [];
		return custom
			.map(normalizeCustomPersonaEntry)
			.filter((persona): persona is CustomPersona => Boolean(persona));
	}

	function findCustomPersona(settings: unknown, personaId: unknown) {
		const id = normalizePersonaSlug(personaId);
		return customPersonasFromSettings(settings).find((persona) => persona.id === id) ?? null;
	}

	function readSavedPersonaId(saved: unknown) {
		const settings = saved as ProviderSettings | undefined;
		const requested = String(settings?.app?.personaId || '').trim();
		if (isBuiltinPersonaId(requested) || findCustomPersona(saved, requested)) return requested;
		return 'orb';
	}

	function resolveNextPersonaId(settings: Partial<ProviderSettings>, current: ProviderSettings) {
		const merged = { app: { ...(current.app ?? {}), ...(settings.app ?? {}) } };
		const requested = String(settings.app?.personaId || '').trim();
		if (isBuiltinPersonaId(requested) || findCustomPersona(merged, requested)) return requested;
		return readSavedPersonaId(current);
	}

	function resolveSystemPromptPath(personaId: unknown = 'minako', settings: unknown = undefined) {
		if (dependencies.environment.COMETMIND_SYSTEM_PROMPT_PATH) {
			return path.resolve(dependencies.environment.COMETMIND_SYSTEM_PROMPT_PATH);
		}
		const customPersona = findCustomPersona(settings, personaId);
		if (customPersona?.soulPath) return path.resolve(expandHomePath(customPersona.soulPath));
		return resolveBuiltinSoulPath(personaId);
	}

	return {
		customPersonasFromSettings,
		findCustomPersona,
		resolveBuiltinSoulPath,
		resolveNextPersonaId,
		resolveSystemPromptPath
	};
}

export type PersonaResolution = ReturnType<typeof createPersonaResolution>;
