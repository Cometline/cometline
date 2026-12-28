// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '#lib/types.js';
import ConfirmHeader from './WorkspaceGroupDeleteHarness.svelte';
import WorkspaceGroup from './WorkspaceGroup.svelte';

function session(id: string): Session {
	return {
		id,
		workspace_id: 'ws',
		workspace_path: '/work/repo',
		title: id,
		model_id: 'm',
		provider_id: 'p',
		status: 'active',
		origin: 'user',
		token_usage: {
			input_tokens: 0,
			output_tokens: 0,
			cache_read: 0,
			cache_write: 0
		},
		pinned: false,
		agent_mode: 'auto',
		running: false,
		created_at: 1,
		updated_at: 1
	};
}

const originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');

const props = {
	label: 'repo',
	workspacePath: '/work/repo',
	collapsed: false,
	currentSessionId: null,
	deletingID: null,
	pinningID: null,
	onToggle: vi.fn(),
	onNewSession: vi.fn(),
	onDeleteWorkspace: vi.fn(),
	onSelectSession: vi.fn(),
	onDeleteSession: vi.fn(),
	onPinSession: vi.fn(),
	onRenameSession: vi.fn(),
	onSessionContextMenu: vi.fn()
};

describe('WorkspaceGroup header', () => {
	beforeEach(() => {
		Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
			configurable: true,
			value(this: HTMLDialogElement) {
				this.open = true;
			}
		});
		Object.defineProperty(HTMLDialogElement.prototype, 'close', {
			configurable: true,
			value(this: HTMLDialogElement) {
				this.open = false;
			}
		});
	});

	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
	});

	afterAll(() => {
		if (originalShowModal) {
			Object.defineProperty(HTMLDialogElement.prototype, 'showModal', originalShowModal);
		} else {
			Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
		}
		if (originalClose) {
			Object.defineProperty(HTMLDialogElement.prototype, 'close', originalClose);
		} else {
			Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
		}
	});

	it('hides the trash icon when the group has sessions and still shows the count', () => {
		const { getByText, queryByRole } = render(WorkspaceGroup, {
			...props,
			sessions: [session('chat')]
		});

		expect(getByText('1')).toBeTruthy();
		expect(queryByRole('button', { name: 'Delete workspace repo' })).toBeNull();
	});

	it('hides the trash icon when the only sessions are pinned and the group count is 0', () => {
		const { getByRole, getByText, queryByRole } = render(WorkspaceGroup, {
			...props,
			sessions: [],
			canDelete: false
		});

		expect(getByText('0')).toBeTruthy();
		expect(queryByRole('button', { name: 'Delete workspace repo' })).toBeNull();
		expect(getByRole('button', { name: 'New chat in repo' })).toBeTruthy();
	});

	it('shows a trash icon and a zero count when the registered workspace has no sessions', () => {
		const { getByRole, getByText } = render(WorkspaceGroup, {
			...props,
			sessions: [],
			canDelete: true
		});

		expect(getByText('0')).toBeTruthy();
		expect(getByRole('button', { name: 'Delete workspace repo' })).toBeTruthy();
		expect(getByRole('button', { name: 'New chat in repo' })).toBeTruthy();
	});

	it('asks for confirmation, then calls delete', async () => {
		const onDeleteWorkspace = vi.fn();
		const { getByRole } = render(ConfirmHeader, {
			label: 'repo',
			workspacePath: '/work/repo',
			onDeleteWorkspace
		});

		await fireEvent.click(getByRole('button', { name: 'Delete workspace repo' }));
		expect(onDeleteWorkspace).not.toHaveBeenCalled();
		expect(getByRole('button', { name: 'Remove' })).toBeTruthy();

		await fireEvent.click(getByRole('button', { name: 'Remove' }));
		expect(onDeleteWorkspace).toHaveBeenCalledWith('/work/repo');
	});
});
