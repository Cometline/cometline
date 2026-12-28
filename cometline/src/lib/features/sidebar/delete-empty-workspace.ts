import { CometMindApiError, deleteWorkspace } from '#lib/client/cometmind.js';
import { appToastStore } from '#lib/stores/app-toasts.svelte.js';

export async function deleteEmptyWorkspaceRegistration(workspacePath: string): Promise<boolean> {
	try {
		await deleteWorkspace(workspacePath);
		await window.electronAPI?.removeRecentWorkspacePath?.(workspacePath);
		return true;
	} catch (error) {
		if (error instanceof CometMindApiError && error.status === 409) {
			appToastStore.error('This workspace still has chats, so it was not removed.');
			return false;
		}
		appToastStore.error(error instanceof Error ? error.message : 'Failed to remove workspace');
		return false;
	}
}
