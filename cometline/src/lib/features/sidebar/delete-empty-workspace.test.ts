// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	deleteWorkspace: vi.fn(),
	error: vi.fn(),
	removeRecentWorkspacePath: vi.fn()
}));

vi.mock('#lib/client/cometmind.js', () => ({
	CometMindApiError: class CometMindApiError extends Error {
		status: number;
		code: string;
		constructor(status: number, code: string, message: string) {
			super(message);
			this.status = status;
			this.code = code;
		}
	},
	deleteWorkspace: mocks.deleteWorkspace
}));

vi.mock('#lib/stores/app-toasts.svelte.js', () => ({
	appToastStore: { error: mocks.error }
}));

import { CometMindApiError } from '#lib/client/cometmind.js';
import { deleteEmptyWorkspaceRegistration } from './delete-empty-workspace.js';

describe('deleteEmptyWorkspaceRegistration', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.removeRecentWorkspacePath.mockResolvedValue({ removed: true });
		Object.assign(window, {
			electronAPI: { removeRecentWorkspacePath: mocks.removeRecentWorkspacePath }
		});
	});

	it('removes the registration and the recent path', async () => {
		mocks.deleteWorkspace.mockResolvedValue(undefined);

		await expect(deleteEmptyWorkspaceRegistration('/work/empty')).resolves.toBe(true);

		expect(mocks.deleteWorkspace).toHaveBeenCalledWith('/work/empty');
		expect(mocks.removeRecentWorkspacePath).toHaveBeenCalledWith('/work/empty');
	});

	it('leaves the group when delete returns 409', async () => {
		mocks.deleteWorkspace.mockRejectedValue(
			new CometMindApiError(409, 'workspace_has_sessions', 'workspace still has sessions')
		);

		await expect(deleteEmptyWorkspaceRegistration('/work/busy')).resolves.toBe(false);

		expect(mocks.removeRecentWorkspacePath).not.toHaveBeenCalled();
		expect(mocks.error).toHaveBeenCalled();
	});
});
