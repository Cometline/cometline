const PARAGRAPH_BREAK = '\n\n';

export function joinAssistantText(current: string, next: string): string {
	if (!next) return current;
	if (!current.trim() || /^\s/.test(next)) return current + next;
	const left = current.replace(/\s+$/, '');
	return left + PARAGRAPH_BREAK + next;
}
