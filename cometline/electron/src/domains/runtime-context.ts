import type { BrowserWindow, Tray } from 'electron';

export interface RuntimeContext {
	getWindows(): Array<BrowserWindow | null>;
	shouldSuppressSidecarRespawn(): boolean;
}

export interface ShellWindowContext extends RuntimeContext {
	getMainWindow(): BrowserWindow | null;
	getMiniWindow(): BrowserWindow | null;
	getSettingsWindow(): BrowserWindow | null;
	getTray(): Tray | null;
	setTray(tray: Tray | null): void;
	getShortcutCaptureActive(): boolean;
	setShortcutCaptureActive(active: boolean): void;
	getSessionNavigationSuspended(): boolean;
	setSessionNavigationSuspended(suspended: boolean): void;
	getWorkspacePanelOpen(): boolean;
	setWorkspacePanelOpen(open: boolean): void;
	getInboxOpen(): boolean;
	setInboxOpen(open: boolean): void;
}
