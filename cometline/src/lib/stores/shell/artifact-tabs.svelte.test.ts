// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const active = vi.hoisted(() => ({ id: 's1' as string | null }));
vi.mock('#lib/active-session.js', () => ({ getActiveSessionId: () => active.id }));

import { artifactKey } from '#lib/artifacts/artifact-key.js';
import { sessionStore } from '#lib/stores/session.svelte.js';
import { shellStore } from '#lib/stores/shell.svelte.js';

const chart = { title: 'Chart', html: '<p>chart</p>' };
const table = { title: 'Table', html: '<p>table</p>' };
const titles = () => shellStore.workspacePanelArtifacts.map((artifact) => artifact.title);
const shown = () =>
	shellStore.workspacePanelArtifacts.find((a) => a.id === shellStore.workspacePanelArtifactId)
		?.title;

describe('shellStore artifact tabs', () => {
	let unregister: () => void;
	const setWorkspacePanelOpen = vi.fn();

	beforeEach(() => {
		active.id = 's1';
		setWorkspacePanelOpen.mockClear();
		vi.stubGlobal('electronAPI', { setWorkspacePanelOpen });
		unregister = shellStore.registerWorkspacePanelHost();
	});

	afterEach(() => {
		unregister();
		shellStore.clearWorkspacePanelForSession('s1');
		shellStore.clearWorkspacePanelForSession('s2');
		vi.unstubAllGlobals();
	});

	it('opens, focuses, and reuses an artifact', async () => {
		await expect(shellStore.openArtifactForSession('s1', chart)).resolves.toBe(true);
		expect(shellStore.workspacePanelMode).toBe('artifact');
		expect(shellStore.focusedPane).toBe('web');
		expect(setWorkspacePanelOpen).toHaveBeenLastCalledWith(true);
		const id = shellStore.workspacePanelArtifactId;

		shellStore.toggleWorkspacePanel();
		expect(shellStore.workspacePanelOpen).toBe(false);
		await shellStore.openArtifactForSession('s1', { ...chart });
		expect(shellStore.workspacePanelOpen).toBe(true);
		expect(shellStore.workspacePanelArtifactId).toBe(id);
		expect(titles()).toEqual(['Chart']);
	});

	it('is unavailable without a panel host or for another session', async () => {
		expect(shellStore.canOpenArtifactForSession('s2')).toBe(false);
		await expect(shellStore.openArtifactForSession('s2', chart)).resolves.toBe(false);
		unregister();
		expect(shellStore.canOpenArtifactForSession('s1')).toBe(false);
		await expect(shellStore.openArtifactForSession('s1', chart)).resolves.toBe(false);
		expect(shellStore.workspacePanelOpen).toBe(false);
	});

	it('respects the leave guard', async () => {
		await shellStore.openFilePreviewForActive('src/app.ts');
		const guard = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false);
		const stop = shellStore.registerWorkspacePanelLeaveGuard(guard);

		await expect(shellStore.openArtifactForSession('s1', chart)).resolves.toBe(false);
		expect(shellStore.workspacePanelMode).toBe('file');
		expect(titles()).toEqual([]);

		guard.mockImplementationOnce(async () => {
			active.id = 's2';
			return true;
		});
		await expect(shellStore.openArtifactForSession('s1', chart)).resolves.toBe(false);
		active.id = 's1';
		expect(titles()).toEqual([]);

		guard.mockResolvedValueOnce(true);
		await expect(shellStore.openArtifactForSession('s1', chart)).resolves.toBe(true);
		expect(shown()).toBe('Chart');
		expect(shellStore.workspaceSurfaceFileTabs).toEqual(['src/app.ts']);
		stop();
	});

	it('keeps artifacts per session', async () => {
		await shellStore.openArtifactForSession('s1', chart);
		active.id = 's2';
		shellStore.onActiveSessionChange();
		expect(shellStore.workspacePanelOpen).toBe(false);
		expect(titles()).toEqual([]);
		await shellStore.openArtifactForSession('s2', table);
		expect(titles()).toEqual(['Table']);

		active.id = 's1';
		shellStore.onActiveSessionChange();
		expect(shown()).toBe('Chart');

		sessionStore.removeSession('s2', { broadcast: false });
		expect(shellStore.hasArtifactsForSession('s2')).toBe(false);
		expect(shown()).toBe('Chart');
	});

	it('walks history and returns from other surfaces', async () => {
		await shellStore.openArtifactForSession('s1', chart);
		expect(shellStore.canPanelHistoryBack).toBe(false);
		await shellStore.openArtifactForSession('s1', table);
		expect(shellStore.panelHistoryBack()).toBe(true);
		expect(shown()).toBe('Chart');
		expect(shellStore.panelHistoryForward()).toBe(true);
		expect(shown()).toBe('Table');

		shellStore.setWorkspacePanelBrowseSource('wiki');
		expect(shown()).toBeUndefined();
		shellStore.showArtifactPanel();
		expect(shown()).toBe('Table');

		shellStore.closeWorkspacePanel();
		expect(shown()).toBe('Chart');
		shellStore.panelHistoryBack();
		expect(shown()).toBe('Table');
	});

	it('closes the panel with the last artifact and reopens on a browse surface', async () => {
		await shellStore.openArtifactForSession('s1', chart);
		shellStore.closeWorkspacePanel();
		expect(shellStore.workspacePanelOpen).toBe(false);
		expect(shellStore.focusedPane).toBe('chat');
		expect(setWorkspacePanelOpen).toHaveBeenLastCalledWith(false);

		shellStore.toggleWorkspacePanel();
		expect(shellStore.workspacePanelBrowseOpen).toBe(true);
	});

	it('drops artifacts and their history when the transcript is cleared', async () => {
		await shellStore.openArtifactForSession('s1', chart);
		await shellStore.openArtifactForSession('s1', table);
		shellStore.clearArtifactsForSession('s1');
		expect(titles()).toEqual([]);
		expect(shellStore.workspacePanelOpen).toBe(false);
		expect(setWorkspacePanelOpen).toHaveBeenLastCalledWith(false);

		await shellStore.openArtifactForSession('s1', chart);
		expect(shellStore.canPanelHistoryBack).toBe(false);
	});

	it('starts empty after a reload and resyncs the native open flag', async () => {
		await shellStore.openArtifactForSession('s1', chart);
		vi.resetModules();
		const fresh = (await import('#lib/stores/shell.svelte.js')).shellStore;
		fresh.onActiveSessionChange();
		expect(setWorkspacePanelOpen).toHaveBeenLastCalledWith(false);
		expect(fresh.workspacePanelOpen).toBe(false);
		expect(fresh.workspacePanelArtifacts).toEqual([]);
		expect(fresh.contentSurface).not.toBe('artifact');
	});

	describe('inline collapse', () => {
		const key = artifactKey(chart);
		const collapsed = (session = 's1') => shellStore.isArtifactCollapsed(session, key);
		const toggle = () => shellStore.toggleArtifactCollapsed('s1', key);

		it('follows the tab and the panel', async () => {
			expect(collapsed()).toBe(false);
			await shellStore.openArtifactForSession('s1', chart);
			await shellStore.openArtifactForSession('s1', table);
			expect(collapsed()).toBe(true);
			expect(collapsed('s2')).toBe(false);

			shellStore.setWorkspacePanelBrowseSource('wiki');
			expect(collapsed()).toBe(true);
			shellStore.openTerminalPanel();
			expect(collapsed()).toBe(true);

			shellStore.toggleWorkspacePanel();
			expect(collapsed()).toBe(false);
			shellStore.toggleWorkspacePanel();
			expect(collapsed()).toBe(true);

			shellStore.showArtifactPanel();
			shellStore.closeArtifactTabForActive(shellStore.workspacePanelArtifacts[0].id);
			expect(collapsed()).toBe(false);
			expect(shellStore.isArtifactCollapsed('s1', artifactKey(table))).toBe(true);
			shellStore.closeWorkspacePanel();
			expect(shellStore.isArtifactCollapsed('s1', artifactKey(table))).toBe(false);
		});

		it('holds a manual choice until the next transition', async () => {
			toggle();
			expect(collapsed()).toBe(true);
			toggle();
			toggle();

			await shellStore.openArtifactForSession('s1', chart);
			toggle();
			expect(collapsed()).toBe(false);
			await shellStore.openArtifactForSession('s1', table);
			shellStore.setWorkspacePanelBrowseSource('wiki');
			active.id = 's2';
			shellStore.onActiveSessionChange();
			active.id = 's1';
			shellStore.onActiveSessionChange();
			expect(collapsed()).toBe(false);

			shellStore.toggleWorkspacePanel();
			shellStore.toggleWorkspacePanel();
			expect(collapsed()).toBe(true);

			shellStore.toggleWorkspacePanel();
			expect(collapsed()).toBe(false);
			toggle();
			shellStore.toggleWorkspacePanel();
			shellStore.toggleWorkspacePanel();
			expect(collapsed()).toBe(false);
		});

		it('forgets choices when the session is cleared', async () => {
			toggle();
			shellStore.clearArtifactsForSession('s1');
			expect(collapsed()).toBe(false);
			await shellStore.openArtifactForSession('s1', chart);
			shellStore.clearWorkspacePanelForSession('s1');
			expect(collapsed()).toBe(false);
		});
	});
});
