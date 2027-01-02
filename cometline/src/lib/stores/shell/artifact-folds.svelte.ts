import { artifactKey } from '#lib/artifacts/artifact-key.js';
import {
	openArtifactTabs,
	type ArtifactDocument,
	type WorkspacePanelState
} from '#lib/features/workspace/workspace-panel-state.js';

type SessionFolds = {
	/** Keys of artifacts open in the panel. */
	open: ReadonlySet<string>;
	/** Manual choices made since each artifact's latest open or close. */
	manual: Readonly<Record<string, boolean>>;
};

const EMPTY: SessionFolds = { open: new Set(), manual: {} };

/**
 * Whether each inline artifact preview is collapsed. Previews follow their
 * panel tab; a manual choice holds until that tab next opens or closes.
 * State lives outside the thread so it survives virtualized unmounts.
 */
export function createArtifactFolds() {
	let bySession = $state.raw<Record<string, SessionFolds>>({});
	const keys = new WeakMap<object, string>();

	function keyOf(artifact: ArtifactDocument) {
		let key = keys.get(artifact);
		if (!key) {
			key = artifactKey(artifact);
			keys.set(artifact, key);
		}
		return key;
	}

	const foldsFor = (sessionId: string) => bySession[sessionId] ?? EMPTY;

	function set(sessionId: string, folds: SessionFolds) {
		bySession = { ...bySession, [sessionId]: folds };
	}

	function isCollapsed(sessionId: string, key: string) {
		const folds = foldsFor(sessionId);
		return folds.manual[key] ?? folds.open.has(key);
	}

	return {
		sync(sessionId: string, state: WorkspacePanelState) {
			const prev = foldsFor(sessionId);
			const open = new Set(openArtifactTabs(state).map((id) => keyOf(state.artifacts![id])));
			const changed = [...open, ...prev.open].filter(
				(key) => open.has(key) !== prev.open.has(key)
			);
			if (changed.length === 0) return;
			const manual = { ...prev.manual };
			for (const key of changed) delete manual[key];
			set(sessionId, { open, manual });
		},
		clear(sessionId: string) {
			if (!(sessionId in bySession)) return;
			const next = { ...bySession };
			delete next[sessionId];
			bySession = next;
		},
		isOpen: (sessionId: string, key: string) => foldsFor(sessionId).open.has(key),
		isCollapsed,
		toggle(sessionId: string, key: string) {
			const prev = foldsFor(sessionId);
			set(sessionId, {
				open: prev.open,
				manual: { ...prev.manual, [key]: !isCollapsed(sessionId, key) }
			});
		}
	};
}

export type ArtifactFolds = ReturnType<typeof createArtifactFolds>;
