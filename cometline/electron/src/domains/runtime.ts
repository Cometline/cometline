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
import type { ProviderSettings } from '../../../src/lib/types.js';
import { createOllamaService } from '../services/ollama.js';
import type { SettingsFileResult } from '../shared/api.js';
import { EVENT_CHANNELS } from '../shared/ipc-channels.js';
import { createApplicationMenuTray } from './app-menu-tray.js';
import { APP_SCHEME, registerAppProtocol } from './app-protocol.js';
import { createAutoUpdater } from './auto-updater.js';
import { createBrowserSearchBridge } from './browser-search.js';
import { createCometMindLifecycle } from './cometmind-lifecycle.js';
import { createLinuxTrayHostProbe } from './linux-tray-host.js';
import { createMediaClipboard } from './media-clipboard.js';
import { createPersonas } from './personas.js';
import {
	PDF_PREVIEW_SCHEME,
	createPdfPreviewRegistry,
	registerPdfPreviewProtocol
} from './pdf-preview.js';
import { createProviderAuth } from './provider-auth.js';
import { createRouteSignals } from './route-signals.js';
import { createOrbSoulProposal } from './orb-soul-proposal.js';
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

function recoverMcpAfterWake() {
	const request = http.request(
		MCP_WAKE_RECOVERY_URL,
		{ method: 'POST', timeout: 3_000 },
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

	const ollama = createOllamaService({
		sendProgress: (payload: object) => {
			for (const window of BrowserWindow.getAllWindows()) {
				if (!window.isDestroyed())
					window.webContents.send(EVENT_CHANNELS.onOllamaPullProgress, payload);
			}
		}
	});
	const browserSearch = createBrowserSearchBridge();
	const screenCapture = createScreenCaptureBridge({
		isPreferred: () =>
			Boolean(settingsDomain.readProviderSettings().app?.screenCapturePreferred)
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

	function broadcastProviderSettingsChanged(settings: ProviderSettings) {
		for (const window of BrowserWindow.getAllWindows()) {
			if (!window.isDestroyed()) {
				window.webContents.send(EVENT_CHANNELS.onProviderSettingsChanged, settings);
			}
		}
	}

	function watchDesktopSettings() {
		watchSettingsFile(
			fs,
			path.join(os.homedir(), '.cometmind', 'cometline-desktop.json'),
			() => settingsDomain.readProviderSettings(),
			broadcastProviderSettingsChanged
		);
	}

	function broadcastPersonaAvatarChanged(personaId: string) {
		if (!personaId) return;
		for (const window of BrowserWindow.getAllWindows()) {
			if (!window.isDestroyed())
				window.webContents.send(EVENT_CHANNELS.onPersonaAvatarChanged, personaId);
		}
	}

	function broadcastOrbSoulProposalChanged() {
		for (const window of BrowserWindow.getAllWindows()) {
			if (!window.isDestroyed())
				window.webContents.send(EVENT_CHANNELS.onOrbSoulProposalChanged);
		}
	}

	const personas = createPersonas({
		fs,
		path,
		homedir: os.homedir,
		environment: process.env,
		platform: process.platform,
		app,
		resourcesPath: process.resourcesPath,
		nativeImage,
		runtimeDirectory,
		getMainWindow: () => windows?.getMainWindow() ?? null,
		getMiniWindow: () => windows?.getMiniWindow() ?? null,
		getTray: () => tray,
		getSettings: () => settingsDomain.readProviderSettings(),
		writeSettings: (settings) => settingsDomain.writeProviderSettings(settings),
		broadcastProviderSettingsChanged,
		broadcastPersonaAvatarChanged
	});
	const settingsDomain = createSettingsDomain({
		fs,
		path,
		homedir: os.homedir,
		environment: process.env,
		processId: process.pid,
		now: Date.now,
		readSavedPersonaId: personas.readSavedPersonaId,
		resolveNextPersonaId: personas.resolveNextPersonaId,
		resolveSystemPromptPath: personas.resolveSystemPromptPath,
		getFocusedWindow: () => BrowserWindow.getFocusedWindow(),
		showOpenDialog: (window, options) =>
			window instanceof BrowserWindow
				? dialog.showOpenDialog(window, options)
				: dialog.showOpenDialog(options)
	});

	const orbSoulProposal = createOrbSoulProposal({
		fs,
		path,
		homedir: os.homedir,
		environment: process.env,
		resolveSystemPromptPath: personas.resolveSystemPromptPath,
		readPersonaSoul: personas.readPersonaSoul,
		saveCustomPersona: personas.saveCustomPersona,
		getSettings: () => settingsDomain.readProviderSettings(),
		broadcastOrbSoulProposalChanged
	});

	function providerEnv(): NodeJS.ProcessEnv {
		const settings = settingsDomain.readProviderSettings();
		const runtimeProviders = settings.providers.filter(
			(provider) => provider.enabled && provider.enabledModels.length > 0
		);
		const defaultId = String(settings.defaultProviderId || '').trim();
		const active =
			runtimeProviders.find((provider) => provider.id === defaultId) ??
			runtimeProviders[0] ??
			settings.providers[0];
		const model =
			(active &&
			settings.defaultModelId &&
			active.enabledModels?.includes(settings.defaultModelId)
				? settings.defaultModelId
				: null) ||
			active?.enabledModels[0] ||
			active?.selectedModel ||
			active?.models[0] ||
			'';
		const env: NodeJS.ProcessEnv = {
			...process.env,
			COMETMIND_PROVIDER: active?.id ?? '',
			COMETMIND_MODEL: model,
			COMETMIND_LOG_LEVEL: settings.cometmind?.logLevel ?? 'error'
		};
		if (active?.baseURL) env.COMETMIND_BASE_URL = active.baseURL;
		if (active?.apiKey) env.COMETMIND_API_KEY = active.apiKey;
		return { ...env, ...browserSearch.getEnvironment(), ...screenCapture.getEnvironment() };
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
		providerEnv,
		getLogPath,
		getGatewayLogPath: () => getLogPath().replace(/\.log$/, '-gateway.log')
	});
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
		},
		ollama
	});
	const routeSignals = createRouteSignals(shellContext);
	const windowChrome = createWindowChrome(shellContext);
	let deliverCommandEnter = (_webContents: WebContents, _modifiers: CommandEnterModifiers) => {};
	const applicationMenuTray = createApplicationMenuTray({
		context: shellContext,
		readShortcuts: () =>
			settingsDomain.readProviderSettings().shortcuts ?? defaultSettings().shortcuts,
		resolveTrayResourcePath: personas.resolveTrayResourcePath,
		resolveTrayIcon: personas.resolveTrayIcon,
		pathExists: fs.existsSync,
		showMainWindow: () => windows?.showMainWindow(),
		showSettingsWindow: async () => windows?.showSettingsWindow(),
		requestReload: () => routeSignals.requestReload(),
		onCommandEnter: (webContents, modifiers) => deliverCommandEnter(webContents, modifiers)
	});
	const shortcuts = createShortcutCoordinator({
		context: shellContext,
		getShortcuts: () =>
			settingsDomain.readProviderSettings().shortcuts ?? defaultSettings().shortcuts,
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
		getAppIconImage: personas.getAppIconImage,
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
			await cometMind.syncDiscordGateway({
				cometmind: { gateway: { discord: { enabled: false } } }
			});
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
		personas,
		orbSoulProposal,
		providerAuth,
		ollama,
		cometMind,
		updater,
		shortcuts,
		applicationMenuTray,
		windowChrome,
		workspaceWatcher,
		broadcastProviderSettingsChanged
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
		let startupSettings: ProviderSettings;
		try {
			startupSettings = settingsDomain.initializeProviderSettings();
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
		personas.applyProductIcon();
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
			if (startupSettings.cometmind?.gateway?.discord?.enabled) {
				void cometMind.syncDiscordGateway(startupSettings);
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
			void recoverMcpAfterWake();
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
		await cometMind.syncDiscordGateway({
			cometmind: { gateway: { discord: { enabled: false } } }
		});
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
	read: () => ProviderSettings,
	broadcast: (settings: ProviderSettings) => void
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
