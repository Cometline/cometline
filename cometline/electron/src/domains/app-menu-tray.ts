import { app, BrowserWindow, Menu, Tray } from 'electron';
import type {
	CommandEnterModifiers,
	KeyboardShortcuts
} from '../../../src/lib/keyboard-shortcuts.js';
import type { MenuItemConstructorOptions, NativeImage, WebContents } from 'electron';
import { shortcutBindingToAccelerator } from './shortcuts.js';
import type { ShellWindowContext } from './runtime-context.js';

interface ApplicationMenuTrayDependencies {
	context: ShellWindowContext;
	readShortcuts(): KeyboardShortcuts;
	resolveTrayResourcePath(filename: string): string;
	resolveTrayIcon(): NativeImage | null;
	pathExists(filePath: string): boolean;
	showMainWindow(): void;
	showSettingsWindow(): Promise<void>;
	requestReload(): void;
	onCommandEnter(webContents: WebContents, modifiers: CommandEnterModifiers): void;
}

export function createApplicationMenuTray(dependencies: ApplicationMenuTrayDependencies) {
	const {
		context,
		readShortcuts,
		resolveTrayResourcePath,
		resolveTrayIcon,
		pathExists,
		showMainWindow,
		showSettingsWindow,
		requestReload,
		onCommandEnter
	} = dependencies;

	function hiddenCommandEnterItem(shift: boolean): MenuItemConstructorOptions {
		return {
			label: shift ? 'Send Message with Shift' : 'Send Message',
			accelerator: shift ? 'Shift+Command+Enter' : 'Command+Enter',
			visible: false,
			acceleratorWorksWhenHidden: true,
			click: () => {
				const contents = BrowserWindow.getFocusedWindow()?.webContents;
				if (!contents || contents.isDestroyed()) return;
				onCommandEnter(contents, { shift, alt: false, control: false });
			}
		};
	}

	function ensureTray() {
		// Linux shows it through StatusNotifier when the desktop has a tray host.
		if (process.platform !== 'darwin' && process.platform !== 'linux') return false;
		if (context.getTray()) return true;

		const trayIconPath = resolveTrayResourcePath('trayIcon.png');
		const icon = resolveTrayIcon();
		if (!icon || icon.isEmpty()) {
			console.warn('[tray] Failed to create menu bar icon');
			return false;
		}

		const trayImageSource = pathExists(trayIconPath) ? trayIconPath : icon;
		const tray = new Tray(trayImageSource);
		context.setTray(tray);
		(globalThis as typeof globalThis & { __cometlineTray?: Tray }).__cometlineTray = tray;
		tray.setToolTip('Cometline');
		tray.setContextMenu(
			Menu.buildFromTemplate([
				{ label: 'Show Cometline', click: () => showMainWindow() },
				{ label: 'Settings...', click: () => void showSettingsWindow() },
				{ type: 'separator' },
				{ label: 'Quit Cometline', click: () => app.quit() }
			])
		);
		// Linux trays send "Activate" on click and cannot pop the menu up from code.
		if (process.platform === 'linux') tray.on('click', () => showMainWindow());
		else tray.on('click', () => context.getTray()?.popUpContextMenu());

		if (!app.isPackaged) {
			console.log('[tray] Menu bar icon ready', trayImageSource);
			console.log(
				'[tray] If the icon is missing, macOS may be hiding menu bar extras — quit other tray apps or check System Settings → Control Center → Menu Bar Only.'
			);
		}
		return true;
	}

	function destroyTray() {
		const tray = context.getTray();
		if (!tray) return;
		tray.destroy();
		context.setTray(null);
	}

	function configureApplicationMenu() {
		const settingsAccelerator = shortcutBindingToAccelerator(readShortcuts().openSettings);
		const settingsItem: MenuItemConstructorOptions = {
			label: 'Settings...',
			...(settingsAccelerator ? { accelerator: settingsAccelerator } : {}),
			click: () => void showSettingsWindow()
		};
		const macApplicationSubmenu: MenuItemConstructorOptions[] = [
			settingsItem,
			{ type: 'separator' },
			{ role: 'services' },
			{ type: 'separator' },
			{ role: 'hide' },
			{ role: 'hideOthers' },
			{ role: 'unhide' },
			{ type: 'separator' },
			{ role: 'quit' }
		];
		// Off macOS, File offers Quit (Ctrl+Q); Ctrl+W is handled by the renderer
		// so a focused terminal can keep it.
		const fileSubmenu: MenuItemConstructorOptions[] =
			process.platform === 'darwin'
				? [{ role: 'close' }]
				: [settingsItem, { type: 'separator' }, { role: 'quit' }];
		const editSubmenu: MenuItemConstructorOptions[] = [
			{ role: 'undo' },
			{ role: 'redo' },
			{ type: 'separator' },
			{ role: 'cut' },
			{ role: 'copy' },
			{ role: 'paste' },
			{ role: 'selectAll' },
			...(process.platform === 'darwin'
				? [hiddenCommandEnterItem(false), hiddenCommandEnterItem(true)]
				: [])
		];
		const viewSubmenu: MenuItemConstructorOptions[] = [
			{
				// On macOS, `registerAccelerator: false` is ignored (NSMenuItem always
				// registers key equivalents). Own ⌘R exclusively via before-input so a
				// bare "R" / menu keyEquivalent can never open the refresh confirm.
				label: process.platform === 'darwin' ? 'Reload\t⌘R' : 'Reload',
				...(process.platform === 'darwin'
					? {}
					: {
							accelerator: 'CmdOrControl+R',
							registerAccelerator: false
						}),
				click: () => requestReload()
			},
			...(!app.isPackaged ? [{ role: 'toggleDevTools' as const }] : []),
			{ type: 'separator' },
			{ role: 'resetZoom' },
			{ role: 'zoomIn' },
			{ role: 'zoomOut' },
			{ type: 'separator' },
			{ role: 'togglefullscreen' }
		];
		const template: MenuItemConstructorOptions[] = [
			...(process.platform === 'darwin'
				? [{ label: app.name, submenu: macApplicationSubmenu }]
				: []),
			{ label: 'File', submenu: fileSubmenu },
			{ label: 'Edit', submenu: editSubmenu },
			{ label: 'View', submenu: viewSubmenu },
			{
				label: 'Window',
				submenu: [{ role: 'minimize' }, { role: 'zoom' }]
			}
		];
		Menu.setApplicationMenu(Menu.buildFromTemplate(template));
	}

	return { configureApplicationMenu, destroyTray, ensureTray };
}
