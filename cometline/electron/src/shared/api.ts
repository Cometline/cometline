import type { CommandEnterSignal, ShortcutAction } from '#lib/keyboard-shortcuts.js';
import type { DesktopPatch, DesktopSettings } from '#lib/features/settings/settings-patch.js';
import type { TerminalSnapshot } from '#lib/types.js';

export interface ElectronAPI {
	restartCometMind(): void;
	getClientToken(): Promise<string>;
	openExternal(url: string): Promise<boolean>;
	copyMediaFile(sessionId: string, mediaId: string): Promise<CopyMediaFileResult>;
	getDesktopSettings(): Promise<DesktopSettings>;
	saveDesktopSettings(patch: DesktopPatch): Promise<DesktopSettings>;
	getCodexAuthStatus(): Promise<{
		authenticated: boolean;
		authPath: string;
		accountID?: string;
		error?: string;
	}>;
	startCodexLogin(): Promise<{ started: boolean; message: string }>;
	getXaiAuthStatus(): Promise<{ authenticated: boolean; authPath: string; error?: string }>;
	startXaiLogin(): Promise<{ started: boolean; message: string }>;
	getOpenAtLogin(): Promise<OpenAtLoginState>;
	setOpenAtLogin(enabled: boolean): Promise<OpenAtLoginState>;
	getScreenCaptureAccess(): Promise<ScreenCaptureAccessState>;
	setScreenCapturePreferred(enabled: boolean): Promise<ScreenCaptureAccessState>;
	openScreenCaptureSettings(): Promise<boolean>;
	openSessionInMainWindow(sessionId: string): Promise<boolean>;
	openSettingsWindow(): Promise<boolean>;
	replayIntroInMainWindow(): Promise<boolean>;
	runSetupWizardInMainWindow(): Promise<boolean>;
	setSidebarOpen(state: SidebarChromeState): void;
	getFullScreen(): Promise<boolean>;
	onFullScreenChange(callback: (isFullScreen: boolean) => void): () => void;
	onWorkspaceChanged(callback: (change: WorkspaceChange) => void): () => void;
	getWorkspacePath(): Promise<string>;
	selectWorkspacePath(): Promise<string | null>;
	browseWorkspacePath(): Promise<string | null>;
	selectBackupFolder(): Promise<SettingsFileResult>;
	setWorkspacePath(workspacePath: string): Promise<string>;
	watchWorkspace(workspacePath: string): Promise<void>;
	listRecentWorkspaces(): Promise<string[]>;
	removeRecentWorkspacePath(workspacePath: string): Promise<{ removed: boolean }>;
	filterExistingWorkspacePaths(paths: string[]): Promise<string[]>;
	pruneWorkspaceStore(): Promise<{ removedRecent: number; clearedCurrent: boolean }>;
	createPdfPreview(request: PdfPreviewRequest): Promise<PdfPreviewResult>;
	revokePdfPreview(token: string): Promise<void>;
	listTerminals(): Promise<TerminalSnapshot[]>;
	createTerminal(payload: TerminalCreatePayload): Promise<TerminalSnapshot>;
	writeTerminal(payload: { sessionId: string; data: string }): Promise<boolean>;
	resizeTerminal(payload: TerminalResizePayload): Promise<boolean>;
	terminateTerminal(sessionId: string): Promise<boolean>;
	removeTerminal(sessionId: string): Promise<boolean>;
	onTerminalData(callback: (payload: { sessionId: string; data: string }) => void): () => void;
	onTerminalExit(callback: (snapshot: TerminalSnapshot) => void): () => void;
	getAppVersion(): Promise<string>;
	getUpdateState(): Promise<UpdateState>;
	checkForUpdates(): Promise<UpdateState>;
	installUpdate(): Promise<boolean>;
	onUpdateState(callback: (state: UpdateState) => void): () => void;
	setShortcutCaptureActive(active: boolean): void;
	setSessionNavigationSuspended(suspended: boolean): void;
	setWorkspacePanelOpen(open: boolean): void;
	setInboxOpen(open: boolean): void;
	confirmCloseWindow(): void;
	onCloseWorkspacePanel(callback: () => void): () => void;
	onCloseInbox(callback: () => void): () => void;
	onRequestCloseWindow(callback: () => void): () => void;
	onRequestReload(callback: () => void): () => void;
	onNavigateSession(callback: (direction: 'prev' | 'next') => void): () => void;
	onShortcutAction(callback: (action: ShortcutAction) => void): () => void;
	onCommandEnter(callback: (signal: CommandEnterSignal) => void): () => void;
	onDesktopSettingsChanged(callback: (settings: DesktopSettings) => void): () => void;
	onReplayIntro(callback: () => void): () => void;
	onRunSetupWizard(callback: () => void): () => void;
	onOpenSession(callback: (sessionId: string) => void): () => void;
	onMiniWindowActivated(callback: () => void): () => void;
	getMiniWindowState(): Promise<MiniWindowState>;
	saveMiniWindowState(state: {
		sessionId?: string;
		lastActiveAt?: number;
	}): Promise<MiniWindowState>;
	notifyJob(payload: { title: string; body: string }): void;
	loadComposerHistory(): Promise<ComposerHistoryEntry[]>;
	appendComposerHistory(entry: ComposerHistoryEntry): Promise<ComposerHistoryResult>;
}

export type CopyMediaFileResult = { ok: true } | { ok: false; error: string };

export interface WorkspaceChange {
	workspacePath: string;
	paths: string[];
	gitChanged: boolean;
}

export interface TerminalCreatePayload {
	sessionId: string;
	workspacePath: string;
	cols?: number;
	rows?: number;
}

export interface TerminalResizePayload {
	sessionId: string;
	cols: number;
	rows: number;
}

export interface ComposerHistoryEntry {
	display: string;
	text?: string;
	pastes?: string[];
	timestamp: number;
	workspacePath: string;
	sessionId: string;
}

export type ComposerHistoryResult =
	| { ok: true; entries: ComposerHistoryEntry[] }
	| { ok: false; error: string; entries: ComposerHistoryEntry[] };

export interface MiniWindowState {
	sessionId: string;
	lastActiveAt: number;
	inactivityTimeoutMinutes: number;
}

export interface OpenAtLoginState {
	openAtLogin: boolean;
	status?: string;
	needsApproval?: boolean;
	openedSettings?: boolean;
	isDev?: boolean;
	message?: string;
}

export type ScreenCaptureAccessStatus =
	| 'granted'
	| 'denied'
	| 'not-determined'
	| 'restricted'
	| 'unknown'
	| 'unsupported';

export interface ScreenCaptureAccessState {
	preferred: boolean;
	status: ScreenCaptureAccessStatus;
	openedSettings?: boolean;
	message?: string;
}

export type SettingsFileResult = { canceled: true } | { canceled: false; path: string };

export interface SidebarChromeState {
	open: boolean;
	duration: number;
}

export type UpdateStatus = 'idle' | 'checking' | 'downloading' | 'ready' | 'error';

export interface UpdateState {
	status: UpdateStatus;
	version?: string;
	percent?: number;
	message?: string;
	updatedAt?: number;
}

export type PdfPreviewRequest =
	| { scope: 'workspace'; workspacePath: string; relativePath: string }
	| { scope: 'wiki'; relativePath: string };

export type PdfPreviewResult =
	| { ok: true; token: string; url: string }
	| { ok: false; error: string };
