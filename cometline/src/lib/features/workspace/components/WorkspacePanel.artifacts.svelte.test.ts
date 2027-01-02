// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Session } from '#lib/types.js';

const { emptyComponent } = vi.hoisted(() => ({ emptyComponent: () => ({}) }));
vi.mock('./FileTreeBrowser.svelte', () => ({ default: emptyComponent }));
vi.mock('./WorkspaceFileSurface.svelte', () => ({ default: emptyComponent }));
vi.mock('./GitChangesBrowser.svelte', () => ({ default: emptyComponent }));
vi.mock('./GitDiffView.svelte', () => ({ default: emptyComponent }));
vi.mock('./TerminalPanel.svelte', () => ({ default: emptyComponent }));
vi.mock('#lib/components/ConfirmActionModal.svelte', () => ({ default: emptyComponent }));

import WorkspacePanel from './WorkspacePanel.svelte';
import { artifactDocument } from '#lib/artifacts/artifact-document.js';
import { shellStore } from '#lib/stores/shell.svelte.js';
import { sessionStore } from '#lib/stores/session.svelte.js';

const session: Session = {
	id: 'artifacts',
	workspace_id: 'repo',
	workspace_path: '/repo',
	title: 'Artifacts',
	model_id: 'model',
	provider_id: 'provider',
	status: 'active',
	origin: 'user',
	agent_mode: 'auto',
	pinned: false,
	running: false,
	created_at: 0,
	updated_at: 0,
	token_usage: { input_tokens: 0, output_tokens: 0, cache_read: 0, cache_write: 0 }
};
const other = { ...session, id: 'other' };
const chart = { title: 'Chart', html: '<p>chart</p>' };
const table = { title: 'Table', html: '<p>table</p>' };
let unregister: () => void;

const open = (artifact: typeof chart) => shellStore.openArtifactForSession(session.id, artifact);
const frameFor = (root: HTMLElement, title: string) =>
	root.querySelector<HTMLIFrameElement>(`iframe[title="${title}"]`);
const post = (frame: HTMLIFrameElement, data: object) =>
	fireEvent(
		window,
		new MessageEvent('message', { source: frame.contentWindow, origin: 'null', data })
	);

beforeEach(() => {
	sessionStore.selectSession(session);
	unregister = shellStore.registerWorkspacePanelHost();
});

afterEach(() => {
	cleanup();
	unregister();
	shellStore.clearWorkspacePanelForSession(session.id);
	sessionStore.selectSession(null);
});

it('renders the shared sandboxed document and keeps it across tab switches', async () => {
	await open(chart);
	const { container, getByRole } = render(WorkspacePanel);
	await tick();
	const frame = frameFor(container, 'Chart')!;
	expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
	expect(frame.srcdoc).toBe(artifactDocument(chart.html, { fill: true }));
	expect(frame.srcdoc).toContain("connect-src 'none'");

	await open(table);
	await open(chart);
	await tick();
	expect(container.querySelectorAll('iframe')).toHaveLength(2);
	expect(frameFor(container, 'Chart')).toBe(frame);

	await fireEvent.click(getByRole('tab', { name: 'Table' }));
	expect(frameFor(container, 'Table')!.closest('.panel-layer')).toHaveClass('active');
	expect(frame.closest('.panel-layer')).not.toHaveClass('active');

	await fireEvent.click(getByRole('button', { name: 'Back' }));
	expect(frame.closest('.panel-layer')).toHaveClass('active');

	await fireEvent.click(getByRole('button', { name: 'Wiki files' }));
	expect(frame.closest('.panel-layer')).not.toHaveClass('active');
	await fireEvent.click(getByRole('button', { name: 'Artifacts' }));
	expect(frameFor(container, 'Chart')).toBe(frame);
	expect(frame.closest('.panel-layer')).toHaveClass('active');
});

it('unmounts on session switch and restores on return', async () => {
	await open(chart);
	const { container } = render(WorkspacePanel);
	await tick();
	sessionStore.selectSession(other);
	await tick();
	expect(container.querySelector('iframe')).toBeNull();
	sessionStore.selectSession(session);
	await tick();
	expect(frameFor(container, 'Chart')).not.toBeNull();
});

it('restarts after an error and closes from the tab', async () => {
	await open(chart);
	const { container, getByRole, queryByRole } = render(WorkspacePanel);
	await tick();
	const frame = frameFor(container, 'Chart')!;
	await post(frame, { type: 'artifact-error' });
	expect(getByRole('status')).toHaveTextContent('script error');
	await fireEvent.click(getByRole('button', { name: 'Restart artifact' }));
	expect(queryByRole('status')).toBeNull();
	expect(frameFor(container, 'Chart')).not.toBe(frame);

	await fireEvent.click(getByRole('button', { name: 'Close Chart' }));
	expect(container.querySelector('iframe')).toBeNull();
	expect(shellStore.workspacePanelOpen).toBe(false);
});

it('honors only navigation chords from the focused frame', async () => {
	await open(chart);
	await open(table);
	const { container } = render(WorkspacePanel);
	await tick();
	const frame = frameFor(container, 'Table')!;
	const close = { type: 'artifact-key', key: 'w', code: 'KeyW', metaKey: true };

	await post(frame, close);
	expect(shellStore.workspacePanelArtifacts).toHaveLength(2);

	frame.focus();
	await post(frame, { type: 'artifact-key', key: 'n', code: 'KeyN', metaKey: true });
	expect(shellStore.workspacePanelArtifacts).toHaveLength(2);
	await post(frame, close);
	expect(shellStore.workspacePanelArtifacts.map((a) => a.title)).toEqual(['Chart']);
});
