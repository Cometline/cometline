import { describe, expect, it } from 'vitest';
import { pruneEntries, type PanelHistoryEntry } from './panel-history';
import {
	activeTabId,
	artifactTabsFor,
	clearWorkspacePanelArtifacts,
	closeWorkspacePanel,
	closeWorkspacePanelArtifactTab,
	createWorkspacePanelState,
	openWorkspacePanelArtifact,
	openWorkspacePanelFile,
	repairWorkspacePanelArtifacts,
	replacesActiveFile,
	showWorkspacePanelArtifact
} from './workspace-panel-state';

const chart = { title: 'Chart', html: '<p>chart</p>' };
const table = { title: 'Table', html: '<p>table</p>' };
const empty = () => createWorkspacePanelState('workspace');
const active = (state: ReturnType<typeof empty>) => activeTabId(state.content.artifact);

describe('workspace panel artifacts', () => {
	it('opens artifacts in tabs and reuses an identical one', () => {
		let state = openWorkspacePanelArtifact(empty(), chart);
		const first = active(state);
		expect(state).toMatchObject({ visible: true, surface: 'web', contentSurface: 'artifact' });

		state = openWorkspacePanelArtifact(state, table);
		expect(artifactTabsFor(state)).toHaveLength(2);

		state = openWorkspacePanelArtifact({ ...state, visible: false }, { ...chart });
		expect(artifactTabsFor(state)).toHaveLength(2);
		expect(active(state)).toBe(first);
		expect(state.visible).toBe(true);
	});

	it('closes tab by tab, then hides the panel on a browsable surface', () => {
		let state = openWorkspacePanelArtifact(openWorkspacePanelArtifact(empty(), chart), table);
		const [first, second] = artifactTabsFor(state);
		state = closeWorkspacePanel(state);
		expect(active(state)).toBe(first);
		expect(active(showWorkspacePanelArtifact(state, second))).toBe(second);

		state = closeWorkspacePanel(state);
		expect(state.visible).toBe(false);
		expect(state.contentSurface).not.toBe('artifact');
		expect(artifactTabsFor(state)).toEqual([]);
	});

	it('falls back to another surface with content', () => {
		let state = openWorkspacePanelFile(empty(), 'workspace', 'a.ts');
		expect(replacesActiveFile(state, { mode: 'artifact', artifactId: 'x' })).toBe(true);
		state = openWorkspacePanelArtifact(openWorkspacePanelArtifact(state, chart), table);
		const [first, second] = artifactTabsFor(state);
		state = closeWorkspacePanelArtifactTab(state, first);
		expect(active(state)).toBe(second);
		state = closeWorkspacePanel(state);
		expect(state).toMatchObject({ visible: true, contentSurface: 'workspace' });
	});

	it('repairs stale artifact state', () => {
		const stale = { ...empty(), visible: true, contentSurface: 'artifact' as const };
		expect(repairWorkspacePanelArtifacts(stale, 'workspace')).toMatchObject({
			visible: false,
			contentSurface: 'workspace'
		});

		const open = openWorkspacePanelArtifact(openWorkspacePanelArtifact(empty(), chart), table);
		const [first, second] = artifactTabsFor(open);
		expect(repairWorkspacePanelArtifacts(open, 'workspace')).toBe(open);
		const repaired = repairWorkspacePanelArtifacts(
			{ ...open, artifacts: { [first]: chart } },
			'workspace'
		);
		expect(artifactTabsFor(repaired)).toEqual([first]);
		expect(active(repaired)).toBe(first);
		expect(showWorkspacePanelArtifact(repaired, second)).toBe(repaired);

		const cleared = clearWorkspacePanelArtifacts(open, 'changes');
		expect(cleared).toMatchObject({ visible: false, contentSurface: 'changes' });
		expect(cleared.artifacts).toEqual({});
	});

	it('limits how many closed artifacts stay in memory', () => {
		let state = empty();
		for (let i = 0; i < 15; i++) {
			state = closeWorkspacePanel(
				openWorkspacePanelArtifact(state, { title: `A${i}`, html: `<p>${i}</p>` })
			);
		}
		state = openWorkspacePanelArtifact(state, chart);
		expect(Object.keys(state.artifacts ?? {})).toHaveLength(11);
	});

	it('prunes unavailable history entries', () => {
		const entry = (id: string): PanelHistoryEntry => ({ kind: 'artifact', id });
		const history = { entries: ['a', 'b', 'a', 'c'].map(entry), index: 2 };
		expect(pruneEntries(history, (e) => e.kind === 'artifact' && e.id !== 'b')).toEqual({
			entries: [entry('a'), entry('c')],
			index: 0
		});
		expect(pruneEntries(history, () => false)).toEqual({ entries: [], index: -1 });
		expect(pruneEntries(history, () => true)).toBe(history);
	});
});
