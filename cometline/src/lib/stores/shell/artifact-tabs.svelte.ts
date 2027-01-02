import { getActiveSessionId } from '#lib/active-session.js';
import {
	activateWorkspacePanelArtifactTab,
	clearWorkspacePanelArtifacts,
	closeWorkspacePanelArtifactTab,
	openWorkspacePanelArtifact,
	showWorkspacePanelArtifact,
	type ArtifactDocument,
	type WorkspacePanelState
} from '#lib/features/workspace/workspace-panel-state.js';
import type { ArtifactFolds } from './artifact-folds.svelte';
import type { ShellFocusStore } from './focus.svelte';
import type { PanelHistoryStore } from './panel-history.svelte';
import type { PanelNavigation } from './panel-navigation.svelte';
import { syncWorkspacePanelOpen, type WorkspacePanelStore } from './workspace-panel.svelte';

type ArtifactTabsDeps = {
	panel: WorkspacePanelStore;
	history: PanelHistoryStore;
	focus: ShellFocusStore;
	navigation: PanelNavigation;
	folds: ArtifactFolds;
	confirmLeave: (
		sessionId: string,
		next: { mode: 'artifact'; artifactId: string }
	) => Promise<boolean>;
};

export function createArtifactTabs({
	panel,
	history,
	focus,
	navigation,
	folds,
	confirmLeave
}: ArtifactTabsDeps) {
	let hosted = $state(false);

	function show(sessionId: string, next: WorkspacePanelState) {
		const content = next.content.artifact;
		if (content?.mode !== 'artifact') return false;
		panel.applyPanelState(sessionId, next);
		history.prune(
			sessionId,
			'artifact',
			(entry) => entry.kind === 'artifact' && Boolean(next.artifacts?.[entry.id])
		);
		history.record(sessionId, 'artifact', { kind: 'artifact', id: content.artifactId });
		focus.setFocusedPane('web');
		syncWorkspacePanelOpen(true);
		return true;
	}

	function canOpen(sessionId: string) {
		return hosted && Boolean(sessionId) && getActiveSessionId() === sessionId;
	}

	return {
		/** Registered by the shell that renders the workspace panel. */
		registerWorkspacePanelHost() {
			hosted = true;
			return () => {
				hosted = false;
			};
		},
		canOpenArtifactForSession: canOpen,
		isArtifactOpenInPanel: folds.isOpen,
		isArtifactCollapsed: folds.isCollapsed,
		toggleArtifactCollapsed: folds.toggle,
		async openArtifactForSession(sessionId: string, artifact: ArtifactDocument) {
			if (!canOpen(sessionId)) return false;
			if (!artifact.html.trim()) return false;
			const allowed = await confirmLeave(sessionId, { mode: 'artifact', artifactId: '' });
			// The user may have switched sessions while the leave prompt was open.
			if (!allowed || !canOpen(sessionId)) return false;
			return show(
				sessionId,
				openWorkspacePanelArtifact(panel.panelStateFor(sessionId), artifact)
			);
		},
		showArtifactPanel() {
			const sessionId = getActiveSessionId();
			if (!sessionId) return;
			const current = panel.panelStateFor(sessionId);
			if (current.content.artifact?.mode !== 'artifact') return;
			show(
				sessionId,
				showWorkspacePanelArtifact(current, current.content.artifact.artifactId)
			);
		},
		activateArtifactTabForActive(id: string) {
			const sessionId = getActiveSessionId();
			if (!sessionId) return;
			const current = panel.panelStateFor(sessionId);
			const next = activateWorkspacePanelArtifactTab(current, id);
			if (next !== current) show(sessionId, next);
		},
		closeArtifactTabForActive(id: string) {
			const sessionId = getActiveSessionId();
			if (!sessionId) return;
			const current = panel.panelStateFor(sessionId);
			const next = closeWorkspacePanelArtifactTab(current, id);
			if (next !== current) navigation.closeArtifact(sessionId, next);
		},
		clearArtifactsForSession(sessionId: string) {
			history.prune(sessionId, 'artifact', () => false);
			folds.clear(sessionId);
			if (!panel.hasSession(sessionId)) return;
			const current = panel.panelStateFor(sessionId);
			const next = clearWorkspacePanelArtifacts(
				current,
				panel.defaultContentSurfaceFor(sessionId)
			);
			if (next === current) return;
			panel.applyPanelState(sessionId, next);
			if (getActiveSessionId() === sessionId) panel.syncOpenForActive();
		}
	};
}
