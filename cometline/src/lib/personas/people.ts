import type { CustomPersona } from '#lib/types.js';
import { BUILTIN_PERSONAS, resolvePersona } from './index';

export interface PersonaChoice {
	id: string;
	name: string;
}

export function listPersonaChoices(custom: CustomPersona[] | undefined): PersonaChoice[] {
	const seen = new Set<string>();
	const choices: PersonaChoice[] = [];
	for (const builtin of BUILTIN_PERSONAS) {
		const resolved = resolvePersona(builtin.id, custom);
		seen.add(resolved.id);
		choices.push({ id: resolved.id, name: resolved.label });
	}
	for (const persona of custom ?? []) {
		if (seen.has(persona.id)) continue;
		seen.add(persona.id);
		choices.push({ id: persona.id, name: persona.name });
	}
	return choices;
}

export function filterPersonaChoices(
	choices: PersonaChoice[],
	selfId: string,
	query: string
): PersonaChoice[] {
	const needle = query.trim().toLowerCase();
	return choices.filter((choice) => {
		if (choice.id === selfId) return false;
		if (!needle) return true;
		return choice.name.toLowerCase().includes(needle) || choice.id.toLowerCase().includes(needle);
	});
}
