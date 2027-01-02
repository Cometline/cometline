import {
	canGoBack as historyCanGoBack,
	canGoForward as historyCanGoForward,
	createPanelHistoryState,
	currentEntry,
	entriesEqual,
	goBack as historyGoBack,
	goForward as historyGoForward,
	pruneEntries,
	pushEntry,
	type PanelHistoryEntry,
	type PanelHistoryState
} from '#lib/features/workspace/panel-history.js';
import type { WorkspacePanelTreeSource } from '#lib/features/workspace/workspace-panel-prefs.js';
import type { SurfaceContentKey } from '#lib/features/workspace/workspace-panel-state.js';

function pushSurfaceHistory(
	state: PanelHistoryState,
	entry: PanelHistoryEntry,
	surface: SurfaceContentKey
): PanelHistoryState {
	if (surface === 'web-search') {
		const current = currentEntry(state);
		if (current && entriesEqual(current, entry)) return state;
		let base = state.entries.slice(0, state.index + 1);
		if (base.length === 0 && entry.kind === 'url' && entry.url) {
			base = [{ kind: 'url', url: '' }];
		}
		return { entries: [...base, entry], index: base.length };
	}
	if (surface === 'artifact') {
		// No browse view to seed; history only spans opened artifacts.
		const current = currentEntry(state);
		if (current && entriesEqual(current, entry)) return state;
		const base = state.entries.slice(0, state.index + 1);
		return { entries: [...base, entry], index: base.length };
	}
	const seed: WorkspacePanelTreeSource =
		surface === 'workspace' || surface === 'changes' ? surface : 'wiki';
	return pushEntry(state, entry, seed);
}

export function createPanelHistoryStore() {
	let panelHistoryBySessionSurface = $state<
		Record<string, Partial<Record<SurfaceContentKey, PanelHistoryState>>>
	>({});
	let applyingPanelHistory = false;

	function historyFor(sessionId: string, surface: SurfaceContentKey): PanelHistoryState {
		return panelHistoryBySessionSurface[sessionId]?.[surface] ?? createPanelHistoryState();
	}

	function setHistoryFor(
		sessionId: string,
		surface: SurfaceContentKey,
		state: PanelHistoryState
	) {
		panelHistoryBySessionSurface = {
			...panelHistoryBySessionSurface,
			[sessionId]: {
				...panelHistoryBySessionSurface[sessionId],
				[surface]: state
			}
		};
	}

	function step(
		sessionId: string,
		surface: SurfaceContentKey,
		canStep: (state: PanelHistoryState) => boolean,
		move: (state: PanelHistoryState) => PanelHistoryState
	): PanelHistoryEntry | null {
		const prev = historyFor(sessionId, surface);
		if (!canStep(prev)) return null;
		const next = move(prev);
		setHistoryFor(sessionId, surface, next);
		return currentEntry(next);
	}

	return {
		record(sessionId: string, surface: SurfaceContentKey, entry: PanelHistoryEntry) {
			if (applyingPanelHistory) return;
			const next = pushSurfaceHistory(historyFor(sessionId, surface), entry, surface);
			setHistoryFor(sessionId, surface, next);
		},
		prune(
			sessionId: string,
			surface: SurfaceContentKey,
			keep: (entry: PanelHistoryEntry) => boolean
		) {
			const prev = historyFor(sessionId, surface);
			const next = pruneEntries(prev, keep);
			if (next !== prev) setHistoryFor(sessionId, surface, next);
		},
		canGoBack(sessionId: string, surface: SurfaceContentKey) {
			return historyCanGoBack(historyFor(sessionId, surface));
		},
		canGoForward(sessionId: string, surface: SurfaceContentKey) {
			return historyCanGoForward(historyFor(sessionId, surface));
		},
		stepBack(sessionId: string, surface: SurfaceContentKey) {
			return step(sessionId, surface, historyCanGoBack, historyGoBack);
		},
		stepForward(sessionId: string, surface: SurfaceContentKey) {
			return step(sessionId, surface, historyCanGoForward, historyGoForward);
		},
		whileApplying(apply: () => void) {
			applyingPanelHistory = true;
			try {
				apply();
			} finally {
				applyingPanelHistory = false;
			}
		},
		clearForSession(sessionId: string) {
			if (!(sessionId in panelHistoryBySessionSurface)) return;
			const next = { ...panelHistoryBySessionSurface };
			delete next[sessionId];
			panelHistoryBySessionSurface = next;
		}
	};
}

export type PanelHistoryStore = ReturnType<typeof createPanelHistoryStore>;
