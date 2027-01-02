import { getActiveSessionId } from '#lib/active-session.js';
import type { PanelHistoryEntry } from '#lib/features/workspace/panel-history.js';
import type { WorkspacePanelTreeSource } from '#lib/features/workspace/workspace-panel-prefs.js';
import {
	closeWorkspacePanel as closeWorkspacePanelState,
	openWorkspacePanelFile,
	showWorkspacePanelArtifact,
	openWorkspacePanelUrl as openWorkspacePanelUrlState,
	type SurfaceContentKey,
	type WorkspacePanelState
} from '#lib/features/workspace/workspace-panel-state.js';
import type { FileTreeStore } from './file-tree.svelte';
import type { ShellFocusStore } from './focus.svelte';
import type { PanelHistoryStore } from './panel-history.svelte';
import type { WebContextStore } from './web-context.svelte';
import {
	ownerSurfaceForFile,
	syncWorkspacePanelOpen,
	type WorkspacePanelStore
} from './workspace-panel.svelte';

type PanelNavigationDeps = {
	panel: WorkspacePanelStore;
	history: PanelHistoryStore;
	focus: ShellFocusStore;
	fileTree: FileTreeStore;
	webContext: WebContextStore;
};

export function createPanelNavigation({
	panel,
	history,
	focus,
	fileTree,
	webContext
}: PanelNavigationDeps) {
	function applyPanelHistoryEntry(
		sessionId: string,
		surface: SurfaceContentKey,
		entry: PanelHistoryEntry
	) {
		history.whileApplying(() => {
			panel.showWebSurface(sessionId);
			if (entry.kind === 'browse') {
				panel.setContentSurface(sessionId, entry.source);
				panel.setContentFor(sessionId, entry.source, null);
			} else if (entry.kind === 'file') {
				const owner = ownerSurfaceForFile(entry.path);
				panel.applyPanelState(
					sessionId,
					openWorkspacePanelFile(panel.panelStateFor(sessionId), owner, entry.path)
				);
			} else if (entry.kind === 'git-diff') {
				panel.setContentSurface(sessionId, 'changes');
				panel.setContentFor(sessionId, 'changes', {
					mode: 'git-diff',
					filePath: entry.path
				});
			} else if (entry.kind === 'artifact') {
				panel.applyPanelState(
					sessionId,
					showWorkspacePanelArtifact(panel.panelStateFor(sessionId), entry.id)
				);
			} else if (entry.url) {
				panel.applyPanelState(
					sessionId,
					openWorkspacePanelUrlState(panel.panelStateFor(sessionId), entry.url)
				);
			} else {
				panel.setContentSurface(
					sessionId,
					surface === 'web-search' ? 'web-search' : surface
				);
				if (surface === 'web-search') {
					panel.setContentFor(sessionId, 'web-search', null);
				}
			}
			focus.setFocusedPane('web');
			syncWorkspacePanelOpen(true);
		});
	}

	function promoteBrowseSurface(
		sessionId: string,
		source: WorkspacePanelTreeSource,
		options: { recordHistory?: boolean } = {}
	) {
		const prevSurface = panel.contentSurfaceFor(sessionId);
		const hadSession = panel.hasSession(sessionId);

		panel.setContentSurface(sessionId, source);
		panel.showWebSurface(sessionId);

		if (options.recordHistory !== false) {
			const content = panel.contentFor(sessionId, source);
			if (!content && (!hadSession || prevSurface !== source)) {
				history.record(sessionId, source, { kind: 'browse', source });
			}
		}
		focus.setFocusedPane('web');
		syncWorkspacePanelOpen(true);
	}

	function openBrowseSurface(sessionId: string, source: WorkspacePanelTreeSource) {
		panel.setContentSurface(sessionId, source);
		panel.showWebSurface(sessionId);
		history.record(sessionId, source, { kind: 'browse', source });
		focus.setFocusedPane('web');
		syncWorkspacePanelOpen(true);
	}

	function ensureWorkspacePanelVisible() {
		const sessionId = getActiveSessionId();
		if (!sessionId) return null;
		if (!panel.hasSession(sessionId)) return null;
		panel.showWebSurface(sessionId);
		focus.setFocusedPane('web');
		syncWorkspacePanelOpen(true);
		return true;
	}

	function requestFileTreeFilterFocus() {
		const sessionId = getActiveSessionId();
		if (!sessionId) return;
		if (!panel.hasSession(sessionId)) {
			openBrowseSurface(sessionId, panel.browseSourceFor(sessionId));
		} else {
			ensureWorkspacePanelVisible();
		}
		focus.bumpFileTreeFilterFocus();
	}

	function requestAddressBarFocus() {
		const sessionId = getActiveSessionId();
		if (!sessionId) return;
		if (!panel.hasSession(sessionId)) {
			openBrowseSurface(sessionId, panel.browseSourceFor(sessionId));
		} else {
			ensureWorkspacePanelVisible();
		}
		focus.bumpAddressBarFocus();
	}

	function setWorkspacePanelBrowseSource(source: WorkspacePanelTreeSource) {
		const sessionId = getActiveSessionId();
		if (!sessionId) return;
		promoteBrowseSurface(sessionId, source);
		const content = panel.contentFor(sessionId, source);
		if (content) {
			focus.setFocusedPane('web');
			return;
		}
		if (source === 'wiki' || source === 'workspace') {
			requestFileTreeFilterFocus();
		} else {
			focus.setLastWorkspacePanelFocusTarget('filter');
			focus.setFocusedPane('web');
		}
	}

	function openGitDiff(filePath: string, sessionId: string) {
		panel.showWebSurface(sessionId);
		panel.setContentSurface(sessionId, 'changes');
		panel.setContentFor(sessionId, 'changes', { mode: 'git-diff', filePath });
		history.record(sessionId, 'changes', { kind: 'git-diff', path: filePath });
		focus.setFocusedPane('web');
		syncWorkspacePanelOpen(true);
	}

	function stepHistory(direction: 'back' | 'forward') {
		const sessionId = getActiveSessionId();
		if (!sessionId) return false;
		const surface = panel.contentSurfaceFor(sessionId);
		const entry =
			direction === 'back'
				? history.stepBack(sessionId, surface)
				: history.stepForward(sessionId, surface);
		if (!entry) return false;
		applyPanelHistoryEntry(sessionId, surface, entry);
		return true;
	}

	function closeArtifact(sessionId: string, next: WorkspacePanelState) {
		panel.applyPanelState(
			sessionId,
			next.visible
				? next
				: { ...next, contentSurface: panel.defaultContentSurfaceFor(sessionId) }
		);
		const shown = panel.contentFor(sessionId, 'artifact');
		if (shown?.mode === 'artifact') {
			history.record(sessionId, 'artifact', { kind: 'artifact', id: shown.artifactId });
		}
		if (panel.isVisible(sessionId)) {
			focus.setFocusedPane('web');
			syncWorkspacePanelOpen(true);
		} else {
			focus.requestComposerFocus();
			syncWorkspacePanelOpen(false);
		}
	}

	return {
		closeArtifact,
		ensureWorkspacePanelVisible,
		requestFileTreeFilterFocus,
		requestAddressBarFocus,
		setWorkspacePanelBrowseSource,
		openGitDiff,
		openGitDiffForActive(filePath: string) {
			const sessionId = getActiveSessionId();
			if (!sessionId) return;
			openGitDiff(filePath, sessionId);
		},
		openWorkspacePanelBrowse() {
			const sessionId = getActiveSessionId();
			if (!sessionId) return;
			openBrowseSurface(sessionId, panel.browseSourceFor(sessionId));
			requestFileTreeFilterFocus();
		},
		panelHistoryBack() {
			return stepHistory('back');
		},
		panelHistoryForward() {
			return stepHistory('forward');
		},
		openGitChangesPanel() {
			const sessionId = getActiveSessionId();
			const alreadyShowing =
				!!sessionId &&
				panel.isVisible(sessionId) &&
				panel.contentSurfaceFor(sessionId) === 'changes' &&
				panel.contentFor(sessionId, 'changes') === null;
			setWorkspacePanelBrowseSource('changes');
			if (alreadyShowing) focus.bumpGitChangesOpen();
		},
		toggleWorkspacePanel() {
			const sessionId = getActiveSessionId();
			if (!sessionId) return;

			if (panel.isOpenForActive()) {
				if (panel.activeSurface() === 'terminal') panel.removeTerminal(sessionId);
				panel.softHide(sessionId);
				focus.setFocusedPane('chat');
				focus.requestComposerFocus();
				syncWorkspacePanelOpen(false);
				return;
			}

			if (panel.hasSession(sessionId)) {
				panel.showWebSurface(sessionId);
				focus.setFocusedPane('web');
				syncWorkspacePanelOpen(true);
				const surface = panel.contentSurfaceFor(sessionId);
				const content = panel.contentFor(sessionId, surface);
				if (surface === 'web-search' || content?.mode === 'url') {
					requestAddressBarFocus();
				} else if ((surface === 'wiki' || surface === 'workspace') && content === null) {
					requestFileTreeFilterFocus();
				}
				return;
			}

			setWorkspacePanelBrowseSource('workspace');
		},
		closeWorkspacePanel() {
			const sessionId = getActiveSessionId();
			if (!sessionId) {
				focus.requestComposerFocus();
				syncWorkspacePanelOpen(false);
				return;
			}
			const current = panel.panelStateFor(sessionId);
			const next = closeWorkspacePanelState(current);
			if (current.surface === 'terminal') {
				panel.applyPanelState(sessionId, next);
				focus.requestComposerFocus();
				syncWorkspacePanelOpen(false);
				return;
			}

			const surface = current.contentSurface;
			const content = current.content[surface] ?? null;
			if (content?.mode === 'artifact') {
				closeArtifact(sessionId, next);
				return;
			}
			if (content) {
				panel.applyPanelState(sessionId, next);
				const stillFile = next.content[surface]?.mode === 'file';
				const stillUrl = next.content[surface]?.mode === 'url';
				if (stillFile || stillUrl) {
					focus.setFocusedPane('web');
					return;
				}
				if (surface === 'wiki' || surface === 'workspace') {
					history.record(sessionId, surface, { kind: 'browse', source: surface });
					requestFileTreeFilterFocus();
				} else if (surface === 'web-search') {
					history.record(sessionId, 'web-search', { kind: 'url', url: '' });
					requestAddressBarFocus();
				} else {
					history.record(sessionId, 'changes', { kind: 'browse', source: 'changes' });
					focus.setFocusedPane('web');
				}
				return;
			}

			if (next.contentSurface !== surface) {
				panel.applyPanelState(sessionId, next);
				focus.setFocusedPane('web');
				syncWorkspacePanelOpen(true);
				return;
			}

			panel.applyPanelState(sessionId, next);
			focus.requestComposerFocus();
			syncWorkspacePanelOpen(false);
		},
		clearWorkspacePanelForSession(sessionId: string) {
			panel.clearForSession(sessionId);
			webContext.clearForSession(sessionId);
			history.clearForSession(sessionId);
			fileTree.clearForSession(sessionId);
			if (getActiveSessionId() === sessionId) {
				focus.requestComposerFocus();
				syncWorkspacePanelOpen(false);
			}
		}
	};
}

export type PanelNavigation = ReturnType<typeof createPanelNavigation>;
