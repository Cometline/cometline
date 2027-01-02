import type { App, IpcMainEvent, IpcMainInvokeEvent, Shell } from 'electron';

import type { SettingsFileResult } from '../shared/api.js';
import { EVENT_CHANNELS } from '../shared/ipc-channels.js';
import type { createAutoUpdater } from './auto-updater.js';
import type { createCometMindLifecycle } from './cometmind-lifecycle.js';
import { registerIpcHandlers, type IpcHandlers } from './ipc.js';
import type { createMediaClipboard } from './media-clipboard.js';
import {
	getScreenCaptureAccess,
	openScreenCaptureSettings,
	requestScreenCaptureAccess
} from './media-permissions.js';
import type { createPdfPreviewRegistry } from './pdf-preview.js';
import type { createProviderAuth } from './provider-auth.js';
import type { ShellWindowContext } from './runtime-context.js';
import type {
	DesktopPatch,
	DesktopSettings
} from '../../../src/lib/features/settings/settings-patch.js';
import { saveDesktopSettings } from './settings-apply.js';
import type { createSettingsDomain } from './settings.js';
import type { createShortcutCoordinator } from './shortcuts.js';
import type { createTerminalManager, TerminalCreateInput } from './terminal.js';
import type { createWindowChrome } from './window-chrome.js';
import type { createWindows } from './windows.js';
import { isExternallyOpenableUrl } from './external-url.js';
import type { createWorkspaceWatcher } from './workspace-watcher.js';

type SettingsDomain = ReturnType<typeof createSettingsDomain>;
type Windows = ReturnType<typeof createWindows>;
type Terminals = ReturnType<typeof createTerminalManager>;
type ProviderAuth = ReturnType<typeof createProviderAuth>;
type CometMindLifecycle = ReturnType<typeof createCometMindLifecycle>;
type AutoUpdater = ReturnType<typeof createAutoUpdater>;
type Shortcuts = ReturnType<typeof createShortcutCoordinator>;
type WindowChrome = ReturnType<typeof createWindowChrome>;
type WorkspaceWatcher = ReturnType<typeof createWorkspaceWatcher>;
type PdfPreviewRegistry = ReturnType<typeof createPdfPreviewRegistry>;
type MediaClipboard = ReturnType<typeof createMediaClipboard>;

interface NotificationService {
	isSupported(): boolean;
	new (options: { title: string; body: string }): { show(): void };
}

export interface RuntimeIpcDependencies {
	app: Pick<App, 'getVersion'>;
	Notification: NotificationService;
	shell: Pick<Shell, 'openExternal'>;
	pdfPreview: PdfPreviewRegistry;
	mediaClipboard: MediaClipboard;
	selectBackupFolder(): Promise<SettingsFileResult>;
	context: ShellWindowContext;
	windows: Windows;
	terminals: Terminals;
	settings: SettingsDomain;
	providerAuth: ProviderAuth;
	cometMind: CometMindLifecycle;
	updater: AutoUpdater;
	shortcuts: Pick<Shortcuts, 'refreshGlobalShortcuts'>;
	applicationMenuTray: { configureApplicationMenu(): void };
	windowChrome: Pick<WindowChrome, 'animateWindowButtons'>;
	workspaceWatcher: WorkspaceWatcher;
	broadcastDesktopSettingsChanged(settings: DesktopSettings): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function record(value: unknown): Record<string, unknown> {
	return isRecord(value) ? value : {};
}

function terminalInput(value: unknown): TerminalCreateInput {
	const input = record(value);
	return {
		sessionId: input.sessionId as string,
		workspacePath: input.workspacePath as string,
		cols: input.cols as number | undefined,
		rows: input.rows as number | undefined
	};
}

export function registerRuntimeIpcHandlers(dependencies: RuntimeIpcDependencies) {
	const handlers = {
		notifyJob: (_event: IpcMainEvent, payload: unknown) => {
			const notification = record(payload);
			if (typeof notification.title !== 'string' || !dependencies.Notification.isSupported())
				return;
			new dependencies.Notification({
				title: notification.title,
				body: typeof notification.body === 'string' ? notification.body : ''
			}).show();
		},
		getClientToken: () => dependencies.cometMind.clientToken,
		restartCometMind: async () => {
			await dependencies.cometMind.stop();
			dependencies.cometMind.start();
			await dependencies.cometMind.waitForHealth();
		},
		setShortcutCaptureActive: (_event: IpcMainEvent, active: unknown) =>
			dependencies.context.setShortcutCaptureActive(Boolean(active)),
		setSessionNavigationSuspended: (_event: IpcMainEvent, suspended: unknown) =>
			dependencies.context.setSessionNavigationSuspended(Boolean(suspended)),
		setWorkspacePanelOpen: (_event: IpcMainEvent, open: unknown) =>
			dependencies.context.setWorkspacePanelOpen(Boolean(open)),
		setInboxOpen: (_event: IpcMainEvent, open: unknown) =>
			dependencies.context.setInboxOpen(Boolean(open)),
		confirmCloseWindow: () => dependencies.windows.hideMainWindow(),
		setSidebarOpen: (_event: IpcMainEvent, payload: unknown) =>
			dependencies.windowChrome.animateWindowButtons(
				typeof payload === 'boolean'
					? payload
					: { open: record(payload).open, duration: record(payload).duration }
			),
		getFullScreen: () => {
			const mainWindow = dependencies.windows.getMainWindow();
			return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen());
		},
		getWorkspacePath: () => dependencies.settings.getWorkspacePath(),
		openSessionInMainWindow: (_event: IpcMainInvokeEvent, sessionId: unknown) =>
			dependencies.windows.openSessionInMainWindow(sessionId),
		selectWorkspacePath: () => dependencies.settings.selectWorkspacePath(),
		browseWorkspacePath: () => dependencies.settings.browseWorkspacePath(),
		selectBackupFolder: () => dependencies.selectBackupFolder(),
		setWorkspacePath: (_event: IpcMainInvokeEvent, workspacePath: unknown) =>
			dependencies.settings.writeStoredWorkspacePath(String(workspacePath || '')),
		watchWorkspace: (_event: IpcMainInvokeEvent, workspacePath: unknown) => {
			dependencies.workspaceWatcher.watch(String(workspacePath || ''));
		},
		listRecentWorkspaces: () => dependencies.settings.listRecentWorkspacePaths(),
		removeRecentWorkspacePath: (_event: IpcMainInvokeEvent, workspacePath: unknown) =>
			dependencies.settings.removeRecentWorkspacePath(String(workspacePath || '')),
		filterExistingWorkspacePaths: (_event: IpcMainInvokeEvent, paths: unknown) =>
			dependencies.settings.filterExistingWorkspacePaths(Array.isArray(paths) ? paths : []),
		pruneWorkspaceStore: () => dependencies.settings.pruneWorkspaceStore(),
		createPdfPreview: (_event: IpcMainInvokeEvent, request: unknown) =>
			dependencies.pdfPreview.create(request),
		revokePdfPreview: (_event: IpcMainInvokeEvent, token: unknown) => {
			dependencies.pdfPreview.revoke(token);
		},
		listTerminals: (event: IpcMainInvokeEvent) =>
			dependencies.terminals.isMainWindowSender(event) ? dependencies.terminals.list() : [],
		createTerminal: (event: IpcMainInvokeEvent, payload: unknown = {}) => {
			const input = terminalInput(payload);
			dependencies.terminals.requireInput(event, input.sessionId);
			return dependencies.terminals.create(input.sessionId, input.workspacePath, input);
		},
		writeTerminal: (event: IpcMainInvokeEvent, payload: unknown = {}) => {
			const input = record(payload);
			dependencies.terminals.requireInput(event, input.sessionId);
			return dependencies.terminals.write(input.sessionId as string, input.data as string);
		},
		resizeTerminal: (event: IpcMainInvokeEvent, payload: unknown = {}) => {
			const input = terminalInput(payload);
			dependencies.terminals.requireInput(event, input.sessionId);
			return dependencies.terminals.resize(input.sessionId, input);
		},
		terminateTerminal: (event: IpcMainInvokeEvent, sessionId: unknown) => {
			dependencies.terminals.requireInput(event, sessionId);
			return dependencies.terminals.terminate(sessionId as string);
		},
		removeTerminal: (event: IpcMainInvokeEvent, sessionId: unknown) => {
			dependencies.terminals.requireInput(event, sessionId);
			return dependencies.terminals.terminate(sessionId as string, true);
		},
		getDesktopSettings: () => dependencies.settings.readDesktopSettings(),
		saveDesktopSettings: (_event: IpcMainInvokeEvent, patch: unknown) =>
			saveDesktopSettings(dependencies, record(patch) as DesktopPatch),
		getCodexAuthStatus: () => dependencies.providerAuth.getCodexAuthStatus(),
		startCodexLogin: () => dependencies.providerAuth.startCodexLogin(),
		getXaiAuthStatus: () => dependencies.providerAuth.getXaiAuthStatus(),
		startXaiLogin: () => dependencies.providerAuth.startXaiLogin(),
		openSettingsWindow: async () => {
			await dependencies.windows.showSettingsWindow();
			return true;
		},
		replayIntroInMainWindow: () =>
			dependencies.windows.triggerMainWindowOnboarding(EVENT_CHANNELS.onReplayIntro),
		runSetupWizardInMainWindow: () =>
			dependencies.windows.triggerMainWindowOnboarding(EVENT_CHANNELS.onRunSetupWizard),
		getMiniWindowState: () => dependencies.settings.readMiniWindowState(),
		saveMiniWindowState: (_event: IpcMainInvokeEvent, state: unknown) =>
			dependencies.settings.writeMiniWindowState(record(state)),
		loadComposerHistory: () => dependencies.settings.loadComposerHistoryEntries(),
		appendComposerHistory: (_event: IpcMainInvokeEvent, entry: unknown) =>
			dependencies.settings.appendComposerHistoryEntry(entry),
		getOpenAtLogin: () => {
			const settings = dependencies.settings.readDesktopSettings();
			try {
				return dependencies.windows.readLoginItemState();
			} catch {
				return { openAtLogin: Boolean(settings.app?.openAtLogin), status: 'unknown' };
			}
		},
		setOpenAtLogin: (_event: IpcMainInvokeEvent, openAtLogin: unknown) => {
			const saved = dependencies.settings.writeDesktopSettings({
				app: { openAtLogin: Boolean(openAtLogin) }
			});
			const result = dependencies.windows.applyOpenAtLoginSetting(saved.app.openAtLogin);
			return {
				openAtLogin: result.openAtLogin ?? saved.app.openAtLogin,
				status: result.status ?? 'unknown',
				needsApproval: Boolean(result.needsApproval),
				openedSettings: Boolean(result.openedSettings),
				isDev: Boolean(result.isDev),
				message: result.message
			};
		},
		getScreenCaptureAccess: () => {
			const settings = dependencies.settings.readDesktopSettings();
			return getScreenCaptureAccess(Boolean(settings.app?.screenCapturePreferred));
		},
		setScreenCapturePreferred: async (_event: IpcMainInvokeEvent, preferred: unknown) => {
			const saved = dependencies.settings.writeDesktopSettings({
				app: { screenCapturePreferred: Boolean(preferred) }
			});
			return requestScreenCaptureAccess(Boolean(saved.app?.screenCapturePreferred));
		},
		openScreenCaptureSettings: async () => openScreenCaptureSettings(),
		openExternal: async (_event: IpcMainInvokeEvent, rawUrl: unknown) => {
			if (!isExternallyOpenableUrl(rawUrl)) return false;
			await dependencies.shell.openExternal(String(rawUrl));
			return true;
		},
		copyMediaFile: (_event: IpcMainInvokeEvent, sessionId: unknown, mediaId: unknown) =>
			dependencies.mediaClipboard.copyMediaFile(sessionId, mediaId),
		getAppVersion: () => dependencies.app.getVersion(),
		getUpdateState: () => dependencies.updater.getState(),
		checkForUpdates: () => dependencies.updater.check(),
		installUpdate: () => dependencies.updater.install()
	} satisfies IpcHandlers;

	registerIpcHandlers(handlers, dependencies.windows.isAppContents);
}
