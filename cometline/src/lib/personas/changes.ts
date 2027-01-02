const listeners = new Set<() => void>();

/** Calls `listener` after the roster or a SOUL review changes. Returns a stop function. */
export function onPersonasChanged(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function notifyPersonasChanged() {
	for (const listener of [...listeners]) listener();
}
