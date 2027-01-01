import { getActiveSessionId } from '#lib/active-session.js';

export function createWorkspacePathsStore() {
	let defaultWorkspacePath = $state('/');
	let workspacePath = $state('/');
	let sidebarOrderWorkspacePath = $state('/');
	let sidebarOrderDiscordActive = $state(false);
	let workspacePathReceived = $state(false);

	return {
		get defaultWorkspacePath() {
			return defaultWorkspacePath;
		},
		get workspacePath() {
			return workspacePath;
		},
		get sidebarOrderWorkspacePath() {
			return sidebarOrderWorkspacePath;
		},
		get sidebarOrderDiscordActive() {
			return sidebarOrderDiscordActive;
		},
		get workspacePathReceived() {
			return workspacePathReceived;
		},
		setDefaultWorkspacePath(path: string) {
			defaultWorkspacePath = path;
			if (!getActiveSessionId()) {
				workspacePath = path;
				sidebarOrderWorkspacePath = path;
				sidebarOrderDiscordActive = false;
			}
		},
		initializeDefaultWorkspace(path: string) {
			defaultWorkspacePath = path;
			workspacePath = path;
			sidebarOrderWorkspacePath = path;
			sidebarOrderDiscordActive = false;
			workspacePathReceived = true;
		},
		resetWorkspacePaths() {
			defaultWorkspacePath = '/';
			workspacePath = '/';
			sidebarOrderWorkspacePath = '/';
			sidebarOrderDiscordActive = false;
			workspacePathReceived = false;
		},
		setActiveWorkspacePath(path: string) {
			workspacePath = path;
		},
		setSidebarOrderWorkspacePath(path: string) {
			sidebarOrderWorkspacePath = path;
		},
		setSidebarOrderDiscordActive(active: boolean) {
			sidebarOrderDiscordActive = active;
		},
		commitActiveWorkspace(path: string) {
			workspacePath = path;
			sidebarOrderWorkspacePath = path;
			sidebarOrderDiscordActive = false;
		},
		resetActiveToDefault() {
			workspacePath = defaultWorkspacePath;
			sidebarOrderWorkspacePath = defaultWorkspacePath;
			sidebarOrderDiscordActive = false;
		}
	};
}
