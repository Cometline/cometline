export function nextReasoningEffort(current: string, supported: string[]): string {
	if (supported.length === 0) return current;
	const cycle = ['', ...supported];
	const index = cycle.indexOf(current);
	const next = cycle[(index + 1) % cycle.length];
	return next === undefined ? '' : next;
}
