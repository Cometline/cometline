import path from 'node:path';
import type {
	App,
	BrowserWindow,
	BrowserWindowConstructorOptions,
	Screen,
	Shell,
	Tray
} from 'electron';
import { describe, expect, it, vi } from 'vitest';

import { createWindows } from './windows.js';

type EventHandler = (...args: unknown[]) => void;

class FakeWindow {
	static instances: FakeWindow[] = [];
	static loadURLImplementation: (url: string) => Promise<void> = async () => undefined;
	readonly handlers = new Map<string, EventHandler>();
	readonly webContents = {
		mainFrame: { url: 'app://bundle/' },
		on: vi.fn((event: string, handler: EventHandler) =>
			this.handlers.set(`web:${event}`, handler)
		),
		setWindowOpenHandler: vi.fn(),
		send: vi.fn(),
		isDestroyed: vi.fn(() => false),
		isLoading: vi.fn(() => false),
		getURL: vi.fn(() => '')
	};
	visible = false;
	focused = false;
	readonly destroy = vi.fn();
	readonly focus = vi.fn(() => {
		this.focused = true;
	});
	readonly hide = vi.fn(() => {
		this.visible = false;
		this.focused = false;
	});
	readonly isDestroyed = vi.fn(() => false);
	readonly isFocused = vi.fn(() => this.focused);
	readonly isFullScreen = vi.fn(() => false);
	readonly isMinimized = vi.fn(() => false);
	readonly isVisible = vi.fn(() => this.visible);
	readonly minimize = vi.fn();
	readonly show = vi.fn(() => {
		this.visible = true;
	});
	readonly showInactive = vi.fn(() => {
		this.visible = true;
	});
	readonly loadURL = vi.fn((url: string) => FakeWindow.loadURLImplementation(url));
	readonly once = vi.fn((event: string, handler: EventHandler) =>
		this.handlers.set(`once:${event}`, handler)
	);
	readonly on = vi.fn((event: string, handler: EventHandler) =>
		this.handlers.set(event, handler)
	);
	readonly restore = vi.fn();
	readonly setAlwaysOnTop = vi.fn();
	readonly setFullScreen = vi.fn();
	readonly setFullScreenable = vi.fn();
	readonly setMenuBarVisibility = vi.fn();
	readonly setPosition = vi.fn();
	readonly setBounds = vi.fn();
	readonly setVisibleOnAllWorkspaces = vi.fn();
	readonly setWindowButtonVisibility = vi.fn();

	constructor(readonly options: BrowserWindowConstructorOptions) {
		FakeWindow.instances.push(this);
	}

	getBounds() {
		return { x: 0, y: 0, width: 460, height: 640 };
	}
}

function createController(
	options: {
		packaged?: boolean;
		platform?: NodeJS.Platform;
		quitApp?: () => void;
		canHideToTray?: () => Promise<boolean>;
	} = {}
) {
	FakeWindow.instances = [];
	FakeWindow.loadURLImplementation = async () => undefined;
	const openExternal = vi.fn(async () => undefined);
	const setLoginItemSettings = vi.fn();
	const touchMiniWindowActivity = vi.fn();
	const getLoginItemSettings = vi.fn(() => ({ openAtLogin: true, status: 'not-registered' }));
	const controller = createWindows({
		app: {
			dock: { setIcon: vi.fn() },
			getLoginItemSettings,
			isPackaged: options.packaged ?? true,
			setLoginItemSettings
		} as unknown as Pick<
			App,
			'dock' | 'getLoginItemSettings' | 'isPackaged' | 'setLoginItemSettings'
		>,
		BrowserWindow: FakeWindow as unknown as new (
			options: BrowserWindowConstructorOptions
		) => BrowserWindow,
		ensureTray: vi.fn(() => true),
		getAppIconImage: vi.fn(() => null),
		getAllWindows: () => FakeWindow.instances as unknown as BrowserWindow[],
		getTray: () => ({ setToolTip: vi.fn() }) as unknown as Tray,
		os: { release: () => '22.0.0' },
		path,
		platform: options.platform ?? 'darwin',
		runtimeDirectory: '/runtime',
		screen: {
			getCursorScreenPoint: () => ({ x: 100, y: 100 }),
			getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 900 } })
		} as unknown as Pick<Screen, 'getCursorScreenPoint' | 'getDisplayNearestPoint'>,
		shell: { openExternal } as Pick<Shell, 'openExternal'>,
		shouldKeepWindowsAlive: () => true,
		quitApp: options.quitApp,
		canHideToTray: options.canHideToTray,
		shortcuts: {
			attachMainWindowShortcuts: vi.fn(),
			attachMiniWindowShortcuts: vi.fn(),
			attachSettingsWindowShortcuts: vi.fn(),
			attachWebviewPanelShortcuts: vi.fn()
		},
		windowChrome: {
			clearWindowButtonAnimation: vi.fn(),
			sendFullScreenState: vi.fn(),
			setWindowButtonPosition: vi.fn()
		},
		touchMiniWindowActivity
	});
	return {
		controller,
		getLoginItemSettings,
		openExternal,
		setLoginItemSettings,
		touchMiniWindowActivity
	};
}

describe('window lifecycle factory', () => {
	it('keeps the native frame on Linux with the menu bar hidden, even on Alt', async () => {
		const { controller } = createController({ platform: 'linux' });

		await controller.createMainWindow();
		await controller.prepareMiniWindow();
		await controller.showSettingsWindow();
		const [main] = FakeWindow.instances;
		expect(FakeWindow.instances).toHaveLength(3);
		expect(main.options.titleBarStyle).toBe('default');
		expect(main.options.transparent).toBeUndefined();
		for (const window of FakeWindow.instances) {
			expect(window.options.autoHideMenuBar).toBeUndefined();
			expect(window.setMenuBarVisibility).toHaveBeenCalledWith(false);
		}
	});

	it('shows main and settings windows even when the first paint beats loadURL', async () => {
		const { controller } = createController({ platform: 'linux' });
		FakeWindow.loadURLImplementation = async () => {
			FakeWindow.instances.at(-1)?.handlers.get('once:ready-to-show')?.();
		};

		await controller.createMainWindow();
		await controller.showSettingsWindow();
		const [main, settings] = FakeWindow.instances;
		expect(main.show).toHaveBeenCalled();
		expect(settings.show).toHaveBeenCalled();
	});

	it('quits on Linux when the main window closes without a tray host', async () => {
		const quitApp = vi.fn();
		const { controller } = createController({ platform: 'linux', quitApp });

		await controller.createMainWindow();
		const [main] = FakeWindow.instances;
		const closeEvent = { preventDefault: vi.fn() };
		main.handlers.get('close')?.(closeEvent);
		await Promise.resolve();
		expect(main.destroy).toHaveBeenCalledOnce();
		expect(main.hide).not.toHaveBeenCalled();
		main.handlers.get('closed')?.();
		expect(quitApp).toHaveBeenCalledTimes(1);
	});

	it('asks for a tray host on every Linux close and hides only when one exists', async () => {
		const quitApp = vi.fn();
		const canHideToTray = vi.fn(async () => true);
		const { controller } = createController({ platform: 'linux', quitApp, canHideToTray });

		await controller.createMainWindow();
		const [main] = FakeWindow.instances;
		const closeEvent = { preventDefault: vi.fn() };
		main.handlers.get('close')?.(closeEvent);
		await Promise.resolve();
		expect(closeEvent.preventDefault).toHaveBeenCalledOnce();
		expect(main.hide).toHaveBeenCalledOnce();
		expect(main.destroy).not.toHaveBeenCalled();

		// The panel went away since: the next close really closes.
		canHideToTray.mockResolvedValue(false);
		controller.hideMainWindow();
		await Promise.resolve();
		expect(canHideToTray).toHaveBeenCalledTimes(2);
		expect(main.destroy).toHaveBeenCalledOnce();
		expect(quitApp).not.toHaveBeenCalled();
	});

	it('keeps macOS hide-on-close behavior and never quits from the closed handler', async () => {
		const quitApp = vi.fn();
		const { controller } = createController({ platform: 'darwin', quitApp });

		await controller.createMainWindow();
		const [main] = FakeWindow.instances;
		expect(main.options.titleBarStyle).toBe('hidden');
		const closeEvent = { preventDefault: vi.fn() };
		main.handlers.get('close')?.(closeEvent);
		expect(closeEvent.preventDefault).toHaveBeenCalled();
		main.handlers.get('closed')?.();
		expect(quitApp).not.toHaveBeenCalled();
	});

	it('prewarms the mini renderer without showing it, then activates the same window', async () => {
		const { controller, touchMiniWindowActivity } = createController();

		await controller.prepareMiniWindow();
		const [mini] = FakeWindow.instances;
		expect(mini.loadURL).toHaveBeenCalledWith('app://bundle/mini?prewarm=1');
		expect(mini.showInactive).not.toHaveBeenCalled();
		expect(mini.focus).not.toHaveBeenCalled();
		expect(mini.webContents.send).not.toHaveBeenCalledWith('cometline:activate-mini-window');
		expect(touchMiniWindowActivity).not.toHaveBeenCalled();

		await controller.toggleMiniWindow();
		expect(FakeWindow.instances).toHaveLength(1);
		expect(mini.webContents.send).toHaveBeenCalledWith('cometline:activate-mini-window');
		expect(mini.showInactive).toHaveBeenCalledOnce();
		expect(mini.focus).toHaveBeenCalledOnce();
	});

	it('reuses one in-flight prewarm and can reveal the window before load finishes', async () => {
		const { controller } = createController();
		let finishLoading: (() => void) | undefined;
		FakeWindow.loadURLImplementation = () =>
			new Promise<void>((resolve) => {
				finishLoading = resolve;
			});

		const preparing = controller.prepareMiniWindow();
		await Promise.resolve();
		expect(FakeWindow.instances).toHaveLength(1);

		const toggling = controller.toggleMiniWindow();
		expect(FakeWindow.instances[0].showInactive).toHaveBeenCalledOnce();

		finishLoading?.();
		await Promise.all([preparing, toggling]);
		expect(FakeWindow.instances).toHaveLength(1);
	});

	it('discards a failed prewarm so the next attempt can recover', async () => {
		const { controller } = createController();
		FakeWindow.loadURLImplementation = async () => {
			throw new Error('load failed');
		};

		await expect(controller.prepareMiniWindow()).rejects.toThrow('load failed');
		expect(FakeWindow.instances[0].destroy).toHaveBeenCalledOnce();

		FakeWindow.loadURLImplementation = async () => undefined;
		await controller.prepareMiniWindow();
		expect(FakeWindow.instances).toHaveLength(2);
	});

	it('creates isolated main, mini, and settings windows with their established presentation', async () => {
		const { controller } = createController();
		await controller.createMainWindow();
		await controller.toggleMiniWindow();
		await controller.showSettingsWindow();

		const [main, mini, settings] = FakeWindow.instances;
		expect(main.options).toMatchObject({
			titleBarStyle: 'hidden',
			transparent: true,
			minWidth: 480,
			minHeight: 620,
			webPreferences: {
				preload: '/runtime/dist/preload.cjs',
				contextIsolation: true,
				nodeIntegration: false,
				sandbox: true,
				webviewTag: true,
				devTools: false
			}
		});
		expect(main.loadURL).toHaveBeenCalledWith('app://bundle/');
		expect(mini.options).toMatchObject({
			type: 'panel',
			fullscreenable: false,
			width: 480,
			height: 668,
			paintWhenInitiallyHidden: true,
			webPreferences: {
				backgroundThrottling: false
			}
		});
		expect(mini.setVisibleOnAllWorkspaces).toHaveBeenCalledWith(true, {
			visibleOnFullScreen: true,
			skipTransformProcessType: true
		});
		expect(mini.setAlwaysOnTop).toHaveBeenCalledWith(true, 'floating');
		expect(settings.options.webPreferences?.webviewTag).toBe(false);
		expect(settings.loadURL).toHaveBeenCalledWith('app://bundle/settings');
	});

	it('blocks child navigation, redirects and popups on every app window without opening externally', async () => {
		const { controller, openExternal } = createController();
		await controller.createMainWindow();
		await controller.prepareMiniWindow();
		await controller.showSettingsWindow();
		for (const window of FakeWindow.instances) {
			const { mainFrame } = window.webContents;
			window.webContents.getURL.mockReturnValue(mainFrame.url);
			const child = { parent: mainFrame, url: 'about:srcdoc' };
			for (const url of [
				'https://example.org',
				'http://127.0.0.1:5173/',
				'http://localhost:8080/',
				'app://bundle/',
				'cometline-preview://pdf/token/file.pdf',
				'mailto:test@example.org',
				'data:text/html,test'
			]) {
				for (const initiator of [child, null]) {
					for (const kind of ['will-frame-navigate', 'will-redirect', 'will-navigate']) {
						const event = {
							url,
							isMainFrame: false,
							initiator,
							frame: child,
							preventDefault: vi.fn()
						};
						window.handlers.get(`web:${kind}`)?.(event);
						expect(event.preventDefault).toHaveBeenCalled();
					}
					const top = {
						url,
						isMainFrame: true,
						initiator,
						frame: mainFrame,
						preventDefault: vi.fn()
					};
					window.handlers.get('web:will-navigate')?.(top);
					if (initiator || url !== mainFrame.url)
						expect(top.preventDefault).toHaveBeenCalled();
				}
				const popup = window.webContents.setWindowOpenHandler.mock.calls[0][0];
				expect(popup({ url, referrer: { url: mainFrame.url } })).toEqual({
					action: 'deny'
				});
			}
		}
		expect(openExternal).not.toHaveBeenCalled();
	});

	it('keeps app navigation, external links, srcdoc creation and the PDF viewer stream', async () => {
		const { controller, openExternal } = createController();
		await controller.createMainWindow();
		const [window] = FakeWindow.instances;
		const { mainFrame } = window.webContents;
		const contents = window.webContents as unknown as Electron.WebContents;
		window.webContents.getURL.mockReturnValue(mainFrame.url);
		expect(controller.isAppContents(contents)).toBe(true);
		expect(controller.isAppContents(Object.create(contents))).toBe(false);
		const pdf = { parent: mainFrame, url: 'cometline-preview://pdf/token/file.pdf' };
		const extension = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/';
		const viewer = { parent: pdf, url: extension + 'index.html' };
		const preventDefault = vi.fn();
		for (const [initiator, url] of [
			[mainFrame, 'about:srcdoc'],
			[mainFrame, pdf.url],
			[viewer, extension + 'stream']
		]) {
			window.handlers.get('web:will-frame-navigate')?.({
				isMainFrame: false,
				initiator,
				frame: { parent: initiator },
				url,
				preventDefault
			});
		}
		const navigate = window.handlers.get('web:will-navigate')!;
		const top = { isMainFrame: true, initiator: mainFrame, frame: mainFrame, preventDefault };
		navigate({ ...top, url: 'app://bundle/settings' });
		expect(preventDefault).not.toHaveBeenCalled();
		navigate({ ...top, url: 'https://example.org/' });
		expect(preventDefault).toHaveBeenCalled();
		expect(openExternal).toHaveBeenCalledWith('https://example.org/');
		window.webContents.getURL.mockReturnValue('https://example.org/');
		expect(controller.isAppContents(contents)).toBe(false);
	});

	it('strips preload and Node access from attached webview guests', async () => {
		const { controller } = createController();
		await controller.createMainWindow();
		const [main] = FakeWindow.instances;
		const webPreferences: Record<string, unknown> = {
			preload: '/tmp/evil-preload.js',
			nodeIntegration: true,
			contextIsolation: false,
			sandbox: false,
			devTools: true
		};

		main.handlers.get('web:will-attach-webview')?.({}, webPreferences, {});

		expect(webPreferences).not.toHaveProperty('preload');
		expect(webPreferences).toMatchObject({
			nodeIntegration: false,
			contextIsolation: true,
			sandbox: true,
			devTools: false
		});
	});

	it('opens a session in a live main window without reloading it', async () => {
		const { controller } = createController();
		await controller.createMainWindow();
		const [main] = FakeWindow.instances;
		main.webContents.getURL.mockReturnValue('app://bundle/session/other');
		main.loadURL.mockClear();

		await expect(controller.openSessionInMainWindow('session/with space')).resolves.toBe(true);

		expect(main.webContents.send).toHaveBeenCalledWith(
			'cometline:open-session',
			'session/with space'
		);
		expect(main.loadURL).not.toHaveBeenCalled();
		expect(main.show).toHaveBeenCalled();
		expect(main.focus).toHaveBeenCalled();
	});

	it('loads the session route when the main window has no live page yet', async () => {
		const { controller } = createController();
		await controller.createMainWindow();
		const [main] = FakeWindow.instances;
		main.webContents.isLoading.mockReturnValue(true);
		main.loadURL.mockClear();

		await expect(controller.openSessionInMainWindow('session-1')).resolves.toBe(true);

		expect(main.webContents.send).not.toHaveBeenCalledWith(
			'cometline:open-session',
			'session-1'
		);
		expect(main.loadURL).toHaveBeenCalledWith('app://bundle/session/session-1');
	});

	it('toggles a ready mini window with show/hide only', async () => {
		const { controller, touchMiniWindowActivity } = createController();
		await controller.prepareMiniWindow();
		const [mini] = FakeWindow.instances;

		await controller.toggleMiniWindow();
		expect(mini.showInactive).toHaveBeenCalledOnce();
		expect(mini.webContents.send).toHaveBeenCalledOnce();
		expect(mini.setVisibleOnAllWorkspaces).toHaveBeenCalledOnce();

		await controller.toggleMiniWindow();
		expect(mini.hide).toHaveBeenCalledOnce();
		expect(touchMiniWindowActivity).toHaveBeenCalledOnce();

		await controller.toggleMiniWindow();
		expect(mini.showInactive).toHaveBeenCalledTimes(2);
		expect(mini.webContents.send).toHaveBeenCalledOnce();
		expect(mini.setVisibleOnAllWorkspaces).toHaveBeenCalledOnce();
	});

	it('uses the macOS main-app login item and opens System Settings for approval', () => {
		const { controller, openExternal, setLoginItemSettings } = createController();
		expect(controller.applyOpenAtLoginSetting(true)).toMatchObject({
			openAtLogin: true,
			status: 'not-registered',
			openedSettings: true
		});
		expect(setLoginItemSettings).toHaveBeenCalledWith({
			openAtLogin: true,
			type: 'mainAppService'
		});
		expect(openExternal).toHaveBeenCalledWith(
			'x-apple.systempreferences:com.apple.LoginItems-Settings.extension'
		);
	});
});
