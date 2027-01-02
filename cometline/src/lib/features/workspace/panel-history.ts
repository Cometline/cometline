import type { WorkspacePanelTreeSource } from './workspace-panel-prefs';

export type PanelHistoryEntry =
	| { kind: 'browse'; source: WorkspacePanelTreeSource }
	| { kind: 'file'; path: string }
	| { kind: 'git-diff'; path: string }
	| { kind: 'url'; url: string }
	| { kind: 'artifact'; id: string };

export type PanelHistoryState = {
	entries: PanelHistoryEntry[];
	index: number;
};

export function createPanelHistoryState(): PanelHistoryState {
	return { entries: [], index: -1 };
}

export function entriesEqual(a: PanelHistoryEntry, b: PanelHistoryEntry): boolean {
	if (a.kind !== b.kind) return false;
	if (a.kind === 'browse' && b.kind === 'browse') return a.source === b.source;
	if (a.kind === 'file' && b.kind === 'file') return a.path === b.path;
	if (a.kind === 'git-diff' && b.kind === 'git-diff') return a.path === b.path;
	if (a.kind === 'url' && b.kind === 'url') return a.url === b.url;
	if (a.kind === 'artifact' && b.kind === 'artifact') return a.id === b.id;
	return false;
}

export function currentEntry(state: PanelHistoryState): PanelHistoryEntry | null {
	if (state.index < 0 || state.index >= state.entries.length) return null;
	return state.entries[state.index] ?? null;
}

export function canGoBack(state: PanelHistoryState): boolean {
	return state.index > 0;
}

export function canGoForward(state: PanelHistoryState): boolean {
	return state.index >= 0 && state.index < state.entries.length - 1;
}

export function pushEntry(
	state: PanelHistoryState,
	entry: PanelHistoryEntry,
	seedSource: WorkspacePanelTreeSource = 'wiki'
): PanelHistoryState {
	const current = currentEntry(state);
	if (current && entriesEqual(current, entry)) {
		return state;
	}

	let base = state.entries.slice(0, state.index + 1);
	if (base.length === 0 && entry.kind !== 'browse') {
		base = [{ kind: 'browse', source: seedSource }];
	}

	return {
		entries: [...base, entry],
		index: base.length
	};
}

export function goBack(state: PanelHistoryState): PanelHistoryState {
	if (!canGoBack(state)) return state;
	return { ...state, index: state.index - 1 };
}

export function goForward(state: PanelHistoryState): PanelHistoryState {
	if (!canGoForward(state)) return state;
	return { ...state, index: state.index + 1 };
}

/** Removes entries that can no longer be shown, keeping the cursor in place. */
export function pruneEntries(
	state: PanelHistoryState,
	keep: (entry: PanelHistoryEntry) => boolean
): PanelHistoryState {
	const entries: PanelHistoryEntry[] = [];
	let index = -1;
	state.entries.forEach((entry, i) => {
		if (!keep(entry)) return;
		const last = entries[entries.length - 1];
		if (!last || !entriesEqual(last, entry)) entries.push(entry);
		if (i <= state.index) index = entries.length - 1;
	});
	if (entries.length === state.entries.length) return state;
	return { entries, index: entries.length ? Math.max(index, 0) : -1 };
}
