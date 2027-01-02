import { isDeepStrictEqual } from 'node:util';

import { personaPreferencePatchSchema } from '../../../src/lib/features/settings/schema.js';
import { createPersonaRoster } from '../../../src/lib/personas/roster.js';
import type { AppSettings, PersonaPreferences } from '../../../src/lib/types.js';

/** Returns the next app settings, or null when a model import has nothing to do. */
export function applyPreferencePatch(app: AppSettings, payload: unknown) {
	const { id, changes, expected, importKey } = personaPreferencePatchSchema.parse(payload);
	if (!createPersonaRoster(app.personas.custom).findMember(id))
		throw new Error('Space no longer exists.');
	const preferences = { ...app.personas.preferences };
	const current: PersonaPreferences = Object.hasOwn(preferences, id) ? preferences[id] : {};
	const next = { ...current };
	if (importKey) {
		if (
			current.defaultModel ||
			(current.modelImported &&
				(current.legacyModelId !== importKey || !changes.defaultModel))
		)
			return null;
		if (changes.heroComposer !== undefined || changes.defaultModel === undefined)
			throw new Error('Invalid model import.');
		if (
			changes.defaultModel &&
			`${changes.defaultModel.providerId}:${changes.defaultModel.modelId}` !== importKey
		)
			throw new Error('Mismatched legacy model.');
	}
	for (const key of ['defaultModel', 'heroComposer', 'discord'] as const) {
		if (changes[key] === undefined) continue;
		if (
			expected?.[key] !== undefined &&
			!isDeepStrictEqual(current[key] ?? null, expected[key])
		)
			throw new Error('Persona preferences changed.');
	}
	if (changes.defaultModel !== undefined) {
		next.modelImported = true;
		delete next.legacyModelId;
		if (changes.defaultModel) next.defaultModel = changes.defaultModel;
		else {
			delete next.defaultModel;
			if (importKey) next.legacyModelId = importKey;
		}
	}
	if (changes.heroComposer !== undefined) {
		if (changes.heroComposer) next.heroComposer = changes.heroComposer;
		else delete next.heroComposer;
	}
	if (changes.discord !== undefined) {
		if (changes.discord) next.discord = changes.discord;
		else delete next.discord;
	}
	return {
		app: {
			...app,
			personas: { ...app.personas, preferences: { ...preferences, [id]: next } }
		},
		touchesDiscord: changes.discord !== undefined
	};
}
