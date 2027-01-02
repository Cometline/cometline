export interface PersonaChoice {
	id: string;
	name: string;
}

export function filterPersonaChoices<T extends PersonaChoice>(
	choices: readonly T[],
	selfId: string,
	query: string
): T[] {
	const needle = query.trim().toLowerCase();
	return choices.filter((choice) => {
		if (choice.id === selfId) return false;
		if (!needle) return true;
		return (
			choice.name.toLowerCase().includes(needle) || choice.id.toLowerCase().includes(needle)
		);
	});
}

export function findPersonaChoice<T extends PersonaChoice>(
	choices: readonly T[],
	nameOrId: string
): T | undefined {
	const needle = nameOrId.trim().toLowerCase();
	if (!needle) return undefined;
	return choices.find(
		(choice) => choice.name.toLowerCase() === needle || choice.id.toLowerCase() === needle
	);
}

export type PersonaMentionPart<T extends PersonaChoice = PersonaChoice> =
	| { kind: 'text'; text: string }
	| { kind: 'persona'; text: string; choice: T };

function escapeRegex(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function personaMentionRegex(choices: readonly PersonaChoice[]): RegExp | null {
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

export function splitPersonaMentions<T extends PersonaChoice>(
	text: string,
	choices: readonly T[]
): PersonaMentionPart<T>[] {
	const re = personaMentionRegex(choices);
	if (!re || !text) return text ? [{ kind: 'text', text }] : [];
	const parts: PersonaMentionPart<T>[] = [];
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
