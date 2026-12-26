import type { CustomPersona } from '#lib/types.js';
import { BUILTIN_PERSONAS, resolvePersona } from './index';

export interface PersonaChoice {
	id: string;
	name: string;
}

export function listPersonaChoices(custom: CustomPersona[] | undefined): PersonaChoice[] {
	const seen = new Set<string>();
	const choices: PersonaChoice[] = [];
	for (const builtin of BUILTIN_PERSONAS.filter((persona) => persona.id === 'orb')) {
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
		return (
			choice.name.toLowerCase().includes(needle) || choice.id.toLowerCase().includes(needle)
		);
	});
}

export function findPersonaChoice(
	choices: PersonaChoice[],
	nameOrId: string
): PersonaChoice | undefined {
	const needle = nameOrId.trim().toLowerCase();
	if (!needle) return undefined;
	return choices.find(
		(choice) => choice.name.toLowerCase() === needle || choice.id.toLowerCase() === needle
	);
}

export type PersonaMentionPart =
	| { kind: 'text'; text: string }
	| { kind: 'persona'; text: string; choice: PersonaChoice };

function escapeRegex(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function personaMentionRegex(choices: PersonaChoice[]): RegExp | null {
	const labels = [
		...new Set(
			choices.flatMap((choice) => [choice.name, choice.id]).map((label) => label.trim())
		)
	]
		.filter(Boolean)
		.sort((a, b) => b.length - a.length)
		.map(escapeRegex);
	if (labels.length === 0) return null;
	return new RegExp(`(^|\\s)#(${labels.join('|')})(?=\\s|$)`, 'gi');
}

export function splitPersonaMentions(text: string, choices: PersonaChoice[]): PersonaMentionPart[] {
	const re = personaMentionRegex(choices);
	if (!re || !text) return text ? [{ kind: 'text', text }] : [];
	const parts: PersonaMentionPart[] = [];
	let cursor = 0;
	for (const match of text.matchAll(re)) {
		const prefix = match[1] ?? '';
		const label = match[2] ?? '';
		const start = (match.index ?? 0) + prefix.length;
		const choice = findPersonaChoice(choices, label);
		if (!choice) continue;
		if (start > cursor) parts.push({ kind: 'text', text: text.slice(cursor, start) });
		parts.push({ kind: 'persona', text: `#${choice.name}`, choice });
		cursor = start + label.length + 1;
	}
	if (cursor < text.length) parts.push({ kind: 'text', text: text.slice(cursor) });
	return parts.length > 0 ? parts : [{ kind: 'text', text }];
}
