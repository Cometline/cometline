import {
	app,
	BrowserWindow,
	dialog,
	powerMonitor,
	nativeImage,
	net,
	Notification as ElectronNotification,
	protocol,
	screen as electronScreen,
	shell
} from 'electron';
import type { OpenDialogOptions, WebContents } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';

import type { CommandEnterModifiers } from '../../../src/lib/keyboard-shortcuts.js';
import { defaultSettings } from '../../../src/lib/features/settings/schema.js';
import type { DesktopSettings } from '../../../src/lib/features/settings/settings-patch.js';
import type { SettingsFileResult } from '../shared/api.js';
import { EVENT_CHANNELS, type EventChannel } from '../shared/ipc-channels.js';
import { createAppIcons } from './app-icons.js';
import { createApplicationMenuTray } from './app-menu-tray.js';
import { APP_SCHEME, registerAppProtocol } from './app-protocol.js';
import { createAutoUpdater } from './auto-updater.js';
import { createBrowserSearchBridge } from './browser-search.js';
import { createCometMindLifecycle } from './cometmind-lifecycle.js';
import { createLinuxTrayHostProbe } from './linux-tray-host.js';
import { createMediaClipboard } from './media-clipboard.js';
import {
	PDF_PREVIEW_SCHEME,
	createPdfPreviewRegistry,
	registerPdfPreviewProtocol
} from './pdf-preview.js';
import { createProviderAuth } from './provider-auth.js';
import { createRouteSignals } from './route-signals.js';
import { registerRuntimeIpcHandlers } from './runtime-ipc.js';
import type { ShellWindowContext } from './runtime-context.js';
import { createScreenCaptureBridge } from './screen-capture.js';
import { createSettingsDomain } from './settings.js';
import { createShortcutCoordinator } from './shortcuts.js';
import { createTerminalManager } from './terminal.js';
import { createWindowChrome } from './window-chrome.js';
import { createWindows } from './windows.js';
import { createWorkspaceWatcher } from './workspace-watcher.js';

const runtimeDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

type Windows = ReturnType<typeof createWindows>;
type CometMindLifecycle = ReturnType<typeof createCometMindLifecycle>;

const MINI_WINDOW_PREWARM_DELAY_MS = 300;
const MCP_WAKE_RECOVERY_URL = 'http://127.0.0.1:7700/api/v1/mcp/recovery-runs';

function recoverMcpAfterWake(clientToken: string) {
	const request = http.request(
		MCP_WAKE_RECOVERY_URL,
		{
			method: 'POST',
			timeout: 3_000,
			headers: { Authorization: `Bearer ${clientToken}` }
		},
		(response) => {
			response.resume();
		}
	);
	request.on('error', (error) => {
		console.error('MCP wake recovery failed:', error);
	});
	request.end();
}

let initialized = false;

function resolveCometMindBinary() {
	if (process.env.COMETMIND_BINARY_PATH) return process.env.COMETMIND_BINARY_PATH;
	if (app.isPackaged) return path.join(process.resourcesPath, 'cometmind');
	const devCandidate = path.join(runtimeDirectory, '..', '..', 'cometmind', 'dist', 'cometmind');
	if (fs.existsSync(devCandidate)) return devCandidate;
	return path.join(runtimeDirectory, '..', '..', 'cometmind', 'cometmind');
}

function selectBackupFolder(): Promise<SettingsFileResult> {
	const window = BrowserWindow.getFocusedWindow();
	const options: OpenDialogOptions = {
		properties: ['openDirectory', 'createDirectory'],
		buttonLabel: 'Select backup folder',
		title: 'Choose a folder for CometMind backups'
	};
	const result = window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options);
	return result.then((result) =>
		result.canceled || result.filePaths.length === 0
			? { canceled: true }
			: { canceled: false, path: result.filePaths[0] }
	);
}

export function initializeRuntime() {
	if (initialized) return;
	initialized = true;

	app.setName('Cometline');
	protocol.registerSchemesAsPrivileged([
		{
			scheme: APP_SCHEME,
			privileges: {
				standard: true,
				secure: true,
				supportFetchAPI: true,
				stream: true,
				codeCache: true
			}
		},
		{
			scheme: PDF_PREVIEW_SCHEME,
			privileges: {
				standard: true,
				secure: true,
				supportFetchAPI: true,
				stream: true
			}
		}
	]);

	const hasSingleInstanceLock = app.requestSingleInstanceLock();
	if (!hasSingleInstanceLock) {
		app.quit();
		return;
	}

	let tray: Electron.Tray | null = null;
	let stoppingForQuit = false;
	let stoppedForQuit = false;
	let relaunchForUpdate = false;
	let shortcutCaptureActive = false;
	let sessionNavigationSuspended = false;
	let workspacePanelOpen = false;
	let inboxOpen = false;
	let miniWindowPrewarmTimer: ReturnType<typeof setTimeout> | null = null;
	let windows: Windows | null = null;

	const shellContext: ShellWindowContext = {
		getWindows: () => [
			windows?.getMainWindow() ?? null,
			windows?.getMiniWindow() ?? null,
			windows?.getSettingsWindow() ?? null
		],
		shouldSuppressSidecarRespawn: () => stoppingForQuit || stoppedForQuit || relaunchForUpdate,
		getMainWindow: () => windows?.getMainWindow() ?? null,
		getMiniWindow: () => windows?.getMiniWindow() ?? null,
		getSettingsWindow: () => windows?.getSettingsWindow() ?? null,
		getTray: () => tray,
		setTray: (nextTray) => {
			tray = nextTray;
		},
		getShortcutCaptureActive: () => shortcutCaptureActive,
		setShortcutCaptureActive: (active) => {
			shortcutCaptureActive = active;
		},
		getSessionNavigationSuspended: () => sessionNavigationSuspended,
		setSessionNavigationSuspended: (suspended) => {
			sessionNavigationSuspended = suspended;
		},
		getWorkspacePanelOpen: () => workspacePanelOpen,
		setWorkspacePanelOpen: (open) => {
			workspacePanelOpen = open;
		},
		getInboxOpen: () => inboxOpen,
		setInboxOpen: (open) => {
			inboxOpen = open;
		}
	};

	const browserSearch = createBrowserSearchBridge();
	const screenCapture = createScreenCaptureBridge({
		isPreferred: () => Boolean(settingsDomain.readDesktopSettings().app?.screenCapturePreferred)
	});
	const terminals = createTerminalManager(() => windows?.getMainWindow() ?? null);
	const workspaceWatcher = createWorkspaceWatcher({
		fs,
		path,
		onChange: (change) => {
			for (const window of BrowserWindow.getAllWindows()) {
				if (!window.isDestroyed())
					window.webContents.send(EVENT_CHANNELS.onWorkspaceChanged, change);
			}
		},
		setTimeout,
		clearTimeout
	});

	function broadcast(channel: EventChannel, ...payload: unknown[]) {
		for (const window of BrowserWindow.getAllWindows()) {
			if (!window.isDestroyed()) window.webContents.send(channel, ...payload);
		}
	}

	function broadcastDesktopSettingsChanged(settings: DesktopSettings) {
		broadcast(EVENT_CHANNELS.onDesktopSettingsChanged, settings);
	}

	function watchDesktopSettings() {
		watchSettingsFile(
			fs,
			path.join(os.homedir(), '.cometmind', 'cometline-desktop.json'),
			() => settingsDomain.readDesktopSettings(),
			broadcastDesktopSettingsChanged
		);
	}

	const appIcons = createAppIcons({
		platform: process.platform,
		app,
		resourcesPath: process.resourcesPath,
		nativeImage,
		runtimeDirectory,
		getMainWindow: () => windows?.getMainWindow() ?? null,
		getMiniWindow: () => windows?.getMiniWindow() ?? null,
		getTray: () => tray
	});
	const settingsDomain = createSettingsDomain({
		fs,
		path,
		homedir: os.homedir,
		environment: process.env,
		processId: process.pid,
		now: Date.now,
		getFocusedWindow: () => BrowserWindow.getFocusedWindow(),
		showOpenDialog: (window, options) =>
			window instanceof BrowserWindow
				? dialog.showOpenDialog(window, options)
				: dialog.showOpenDialog(options)
	});

	function sidecarEnvironment(): NodeJS.ProcessEnv {
		return {
			...process.env,
			...browserSearch.getEnvironment(),
			...screenCapture.getEnvironment()
		};
	}

	function getLogsDir() {
		const directory = path.join(os.homedir(), '.cometmind', 'logs');
		if (!fs.existsSync(directory)) fs.mkdirSync(directory, { recursive: true });
		return directory;
	}

	function migrateLegacyLogPaths() {
		const root = path.join(os.homedir(), '.cometmind');
		const logsDir = getLogsDir();
		for (const name of [
			'cometline.log',
			'cometline.log.1',
			'cometline-gateway.log',
			'cometline-gateway.log.1'
		]) {
			const from = path.join(root, name);
			const to = path.join(logsDir, name);
			if (!fs.existsSync(from) || fs.existsSync(to)) continue;
			try {
				fs.renameSync(from, to);
			} catch (error) {
				console.warn(`Failed to migrate log ${name}:`, error);
			}
		}
	}

	function getLogPath() {
		migrateLegacyLogPaths();
		return path.join(getLogsDir(), 'cometline.log');
	}

	const cometMind: CometMindLifecycle = createCometMindLifecycle({
		context: shellContext,
		resolveBinary: resolveCometMindBinary,
		environment: sidecarEnvironment,
		getLogPath,
		onPortInUse: () => void reportPortInUse()
	});
	let reportingPortInUse = false;
	async function reportPortInUse() {
		if (reportingPortInUse) return;
		reportingPortInUse = true;
		try {
			const { response } = await dialog.showMessageBox({
				type: 'error',
				title: 'CometMind cannot start',
				message: 'Another program is using port 7700',
				detail: 'Cometline needs port 7700 for its own CometMind. Another `cometmind serve` is probably running. Stop it with `cometmind process stop serve`, or quit the program using that port, then try again.',
				buttons: ['Try again', 'Quit Cometline'],
				defaultId: 0,
				cancelId: 1,
				noLink: true
			});
			reportingPortInUse = false;
			if (response === 0) cometMind.start();
			else app.quit();
		} finally {
			reportingPortInUse = false;
		}
	}
	const providerAuth = createProviderAuth({
		fs,
		path,
		http,
		crypto,
		fetch,
		platform: { homedir: os.homedir, environment: process.env },
		window: {
			openExternal: shell.openExternal,
			showMessageBox: (options) => dialog.showMessageBox(options)
		}
	});
	const routeSignals = createRouteSignals(shellContext);
	const windowChrome = createWindowChrome(shellContext);
	let deliverCommandEnter = (_webContents: WebContents, _modifiers: CommandEnterModifiers) => {};
	const applicationMenuTray = createApplicationMenuTray({
		context: shellContext,
		readShortcuts: () =>
			settingsDomain.readDesktopSettings().shortcuts ?? defaultSettings().shortcuts,
		resolveTrayResourcePath: appIcons.resolveTrayResourcePath,
		resolveTrayIcon: appIcons.resolveTrayIcon,
		pathExists: fs.existsSync,
		showMainWindow: () => windows?.showMainWindow(),
		showSettingsWindow: async () => windows?.showSettingsWindow(),
		requestReload: () => routeSignals.requestReload(),
		onCommandEnter: (webContents, modifiers) => deliverCommandEnter(webContents, modifiers)
	});
	const shortcuts = createShortcutCoordinator({
		context: shellContext,
		getShortcuts: () =>
			settingsDomain.readDesktopSettings().shortcuts ?? defaultSettings().shortcuts,
		routeSignals,
		showSettingsWindow: async () => windows?.showSettingsWindow(),
		toggleMiniWindow: async () => windows?.toggleMiniWindow(),
		hideMainWindow: () => windows?.hideMainWindow(),
		hideMiniWindow: () => windows?.hideMiniWindow(),
		hideSettingsWindow: () => windows?.hideSettingsWindow()
	});
	deliverCommandEnter = shortcuts.deliverCommandEnter;
	const trayHost = createLinuxTrayHostProbe();
	windows = createWindows({
		app,
		BrowserWindow,
		ensureTray: applicationMenuTray.ensureTray,
		getAppIconImage: appIcons.getAppIconImage,
		getAllWindows: BrowserWindow.getAllWindows,
		getTray: () => tray,
		os,
		path,
		platform: process.platform,
		runtimeDirectory,
		screen: electronScreen,
		shell,
		shouldKeepWindowsAlive: () => !stoppingForQuit && !stoppedForQuit,
		canHideToTray: async () => tray !== null && (await trayHost.isAvailable()),
		quitApp: () => app.quit(),
		shortcuts,
		windowChrome,
		touchMiniWindowActivity: settingsDomain.touchMiniWindowActivity
	});
	const pdfPreview = createPdfPreviewRegistry({
		fs,
		path,
		wikiRoot: path.join(os.homedir(), '.cometmind', 'wiki')
	});
	const mediaClipboard = createMediaClipboard({
		fs,
		path,
		homedir: os.homedir,
		platform: process.platform
	});
	const updater = createAutoUpdater({
		context: shellContext,
		beforeInstall: async () => {
			relaunchForUpdate = true;
			stoppingForQuit = true;
			await cometMind.stop();
		}
	});

	registerRuntimeIpcHandlers({
		app,
		Notification: ElectronNotification,
		shell,
		pdfPreview,
		mediaClipboard,
		selectBackupFolder,
		context: shellContext,
		windows,
		terminals,
		settings: settingsDomain,
		providerAuth,
		cometMind,
		updater,
		shortcuts,
		applicationMenuTray,
		windowChrome,
		workspaceWatcher,
		broadcastDesktopSettingsChanged
	});

	app.whenReady().then(async () => {
		registerPdfPreviewProtocol({ protocol, net, fs, path, registry: pdfPreview });
		if (app.isPackaged) {
			registerAppProtocol({
				bundleDirectory: path.join(runtimeDirectory, '..', 'build'),
				fs,
				net,
				path,
				protocol
			});
		}
		settingsDomain.pruneWorkspaceStore();
		if (process.platform === 'darwin' || process.platform === 'linux') {
			applicationMenuTray.ensureTray();
		}
		let startupSettings: DesktopSettings;
		try {
			startupSettings = settingsDomain.initializeDesktopSettings();
		} catch {
			dialog.showErrorBox(
				'Cannot load settings',
				'Check cometline-settings.json and cometline-desktop.json in ~/.cometmind before restarting.'
			);
			app.exit(1);
			return;
		}
		watchDesktopSettings();
		cometMind.installCliShim();
		appIcons.applyProductIcon();
		windows.applyOpenAtLoginSetting(startupSettings.app?.openAtLogin);
		applicationMenuTray.configureApplicationMenu();
		shortcuts.refreshGlobalShortcuts();
		try {
			await browserSearch.start();
		} catch (error) {
			console.error('Browser search bridge failed to start:', error);
		}
		try {
			await screenCapture.start();
		} catch (error) {
			console.error('Screen capture bridge failed to start:', error);
		}
		cometMind.start();
		const windowReady = windows.createMainWindow();
		const healthReady = cometMind.waitForHealth();
		healthReady.then((healthy) => {
			if (!healthy) {
				console.error('CometMind failed to become healthy');
				return;
			}
		});
		void windowReady
			.then(() => {
				if (stoppingForQuit || stoppedForQuit) return;
				miniWindowPrewarmTimer = setTimeout(() => {
					miniWindowPrewarmTimer = null;
					if (stoppingForQuit || stoppedForQuit) return;
					void windows?.prepareMiniWindow().catch((error) => {
						console.error('Mini window failed to prewarm:', error);
					});
				}, MINI_WINDOW_PREWARM_DELAY_MS);
			})
			.catch((error) => {
				console.error('Mini window prewarm could not be scheduled:', error);
			});
		await windowReady;
		updater.configure();
		app.on('second-instance', () => windows?.showMainWindow());
		app.on('activate', () => windows?.handleAppActivate());
		powerMonitor.on('resume', () => {
			if (!cometMind.portInUse()) void recoverMcpAfterWake(cometMind.clientToken);
		});
	});

	app.on('window-all-closed', () => {
		if (process.platform !== 'darwin') app.quit();
	});
	app.on('before-quit', async (event) => {
		if (stoppedForQuit || stoppingForQuit) return;
		if (relaunchForUpdate) {
			updater.stop();
			return;
		}
		event.preventDefault();
		stoppingForQuit = true;
		try {
			settingsDomain.flushMiniWindowActivity();
		} catch {
			console.error('Could not save mini window activity; check settings.');
		}
		if (miniWindowPrewarmTimer) {
			clearTimeout(miniWindowPrewarmTimer);
			miniWindowPrewarmTimer = null;
		}
		applicationMenuTray.destroyTray();
		updater.stop();
		await browserSearch.stop();
		await screenCapture.stop();
		terminals.terminateAll();
		workspaceWatcher.close();
		await cometMind.stop();
		shortcuts.unregisterAll();
		stoppedForQuit = true;
		app.quit();
	});
	process.on('exit', () => {
		terminals.terminateAll();
		workspaceWatcher.close();
		cometMind.terminateForExit();
	});
}

export function watchSettingsFile(
	fileSystem: Pick<typeof fs, 'watch'>,
	filePath: string,
	read: () => DesktopSettings,
	broadcast: (settings: DesktopSettings) => void
) {
	try {
		fileSystem.watch(filePath, () => {
			try {
				broadcast(read());
			} catch {
				console.error('Could not reload desktop settings; check settings.');
			}
		});
	} catch {
		/* a missing file waits for the next launch */
	}
}
