import type { Event, Input, WebContents } from 'electron';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
	app: { isReady: vi.fn(() => true) },
	globalShortcut: {
		register: vi.fn(() => true),
		unregister: vi.fn(),
		unregisterAll: vi.fn()
	}
}));

import { normalizeKeyboardShortcuts } from '../../../src/lib/keyboard-shortcuts.js';
import type { ShellWindowContext } from './runtime-context.js';
import { createShortcutCoordinator, shortcutBindingToAccelerator } from './shortcuts.js';

function createSettingsShortcutHandler(
	shortcutCaptureActive = false,
	platform?: string,
	shortcuts = normalizeKeyboardShortcuts(undefined),
	window: 'settings' | 'main' | 'mini' = 'settings'
) {
	let handler: ((event: Event, input: Input) => void) | undefined;
	const hideSettingsWindow = vi.fn();
	const hideMainWindow = vi.fn();
	const hideMiniWindow = vi.fn();
	const requestCloseWindow = vi.fn();
	const send = vi.fn();
	const webContents = {
		isDestroyed: () => false,
		send,
		on: vi.fn((event: string, listener: (event: Event, input: Input) => void) => {
			if (event === 'before-input-event') handler = listener;
		})
	} as unknown as WebContents;
	const coordinator = createShortcutCoordinator({
		context: {
			getShortcutCaptureActive: () => shortcutCaptureActive,
			getSessionNavigationSuspended: () => false,
			getInboxOpen: () => false,
			getWorkspacePanelOpen: () => false
		} as unknown as ShellWindowContext,
		getShortcuts: () => shortcuts,
		routeSignals: {
			closeInbox: vi.fn(),
			closeWorkspacePanel: vi.fn(),
			requestCloseWindow,
			requestReload: vi.fn(),
			sendNavigateSession: vi.fn(),
			sendShortcutAction: vi.fn()
		},
		showSettingsWindow: vi.fn(async () => undefined),
		toggleMiniWindow: vi.fn(async () => undefined),
		hideMainWindow,
		hideMiniWindow,
		hideSettingsWindow,
		platform
	});

	if (window === 'main') coordinator.attachMainWindowShortcuts(webContents);
	else if (window === 'mini') coordinator.attachMiniWindowShortcuts(webContents);
	else coordinator.attachSettingsWindowShortcuts(webContents);
	return {
		getHandler: () => handler,
		hideSettingsWindow,
		hideMiniWindow,
		requestCloseWindow,
		send
	};
}

function escapeInput(): Input {
	return {
		type: 'keyDown',
		key: 'Escape',
		code: 'Escape',
		isAutoRepeat: false,
		isComposing: false,
		shift: false,
		control: false,
		alt: false,
		meta: false,
		location: 0,
		modifiers: []
	};
}

describe('settings window shortcuts', () => {
	it('hides the settings window for the configured close shortcut', () => {
		const { getHandler, hideSettingsWindow } = createSettingsShortcutHandler();
		const event = { preventDefault: vi.fn() } as unknown as Event;

		getHandler()?.(event, escapeInput());

		expect(event.preventDefault).toHaveBeenCalledOnce();
		expect(hideSettingsWindow).toHaveBeenCalledOnce();
	});

	it('does not close while a shortcut is being captured', () => {
		const { getHandler, hideSettingsWindow } = createSettingsShortcutHandler(true);
		const event = { preventDefault: vi.fn() } as unknown as Event;

		getHandler()?.(event, escapeInput());

		expect(event.preventDefault).not.toHaveBeenCalled();
		expect(hideSettingsWindow).not.toHaveBeenCalled();
	});

	it('forwards macOS Command+Enter so the page can capture and send', () => {
		const { getHandler, send } = createSettingsShortcutHandler(true, 'darwin');
		const event = { preventDefault: vi.fn() } as unknown as Event;

		getHandler()?.(event, { ...escapeInput(), key: 'Enter', code: 'Enter', meta: true });

		expect(event.preventDefault).toHaveBeenCalledOnce();
		expect(send).toHaveBeenCalledWith('cometline:command-enter', {
			purpose: 'capture',
			shift: false,
			alt: false,
			control: false
		});
	});

	it('submits when Command+Enter is the send shortcut', () => {
		const shortcuts = normalizeKeyboardShortcuts(undefined);
		shortcuts.sendMessage = { key: 'Enter', command: true };
		const { getHandler, send } = createSettingsShortcutHandler(false, 'darwin', shortcuts);
		const event = { preventDefault: vi.fn() } as unknown as Event;

		getHandler()?.(event, { ...escapeInput(), key: 'Enter', code: 'Enter', meta: true });

		expect(send).toHaveBeenCalledWith('cometline:command-enter', {
			purpose: 'submit',
			shift: false,
			alt: false,
			control: false
		});
	});

	it('does not submit Command+Enter when send is plain Enter', () => {
		const { getHandler, send } = createSettingsShortcutHandler(false, 'darwin');
		const event = { preventDefault: vi.fn() } as unknown as Event;

		getHandler()?.(event, { ...escapeInput(), key: 'Enter', code: 'Enter', meta: true });

		expect(event.preventDefault).toHaveBeenCalledOnce();
		expect(send).not.toHaveBeenCalled();
	});

	it('does not forward Command+Enter off macOS', () => {
		const { getHandler, send } = createSettingsShortcutHandler(false, 'win32');
		const event = { preventDefault: vi.fn() } as unknown as Event;

		getHandler()?.(event, { ...escapeInput(), key: 'Enter', code: 'Enter', meta: true });

		expect(event.preventDefault).not.toHaveBeenCalled();
		expect(send).not.toHaveBeenCalled();
	});
});

describe('close window shortcut (Ctrl+W / ⌘W)', () => {
	const keyW = (mods: Partial<Input>): Input => ({
		...escapeInput(),
		key: 'w',
		code: 'KeyW',
		...mods
	});
	const press = (h: ReturnType<typeof createSettingsShortcutHandler>, input: Input) => {
		const event = { preventDefault: vi.fn() } as unknown as Event;
		h.getHandler()?.(event, input);
		return event;
	};

	it('closes the settings and mini windows with Ctrl+W on Linux', () => {
		const settings = createSettingsShortcutHandler(false, 'linux');
		expect(press(settings, keyW({ control: true })).preventDefault).toHaveBeenCalledOnce();
		expect(settings.hideSettingsWindow).toHaveBeenCalledOnce();

		const mini = createSettingsShortcutHandler(false, 'linux', undefined, 'mini');
		press(mini, keyW({ control: true }));
		expect(mini.hideMiniWindow).toHaveBeenCalledOnce();
	});

	it('leaves Ctrl+W in the main window to its renderer on Linux (terminal keeps it)', () => {
		const main = createSettingsShortcutHandler(false, 'linux', undefined, 'main');
		const event = press(main, keyW({ control: true }));
		expect(event.preventDefault).not.toHaveBeenCalled();
		expect(main.requestCloseWindow).not.toHaveBeenCalled();
	});

	it('does not treat Ctrl+Shift+W, Alt+W, or Cmd+W as close on Linux', () => {
		for (const mods of [
			{ control: true, shift: true },
			{ control: true, alt: true },
			{ meta: true }
		]) {
			const settings = createSettingsShortcutHandler(false, 'linux');
			expect(press(settings, keyW(mods)).preventDefault).not.toHaveBeenCalled();
			expect(settings.hideSettingsWindow).not.toHaveBeenCalled();
		}
	});

	it('keeps macOS: Cmd+W closes, Ctrl+W does not, and the main window handles it', () => {
		const settings = createSettingsShortcutHandler(false, 'darwin');
		press(settings, keyW({ meta: true }));
		expect(settings.hideSettingsWindow).toHaveBeenCalledOnce();

		const ctrl = createSettingsShortcutHandler(false, 'darwin');
		expect(press(ctrl, keyW({ control: true })).preventDefault).not.toHaveBeenCalled();

		const main = createSettingsShortcutHandler(false, 'darwin', undefined, 'main');
		press(main, keyW({ meta: true }));
		expect(main.requestCloseWindow).toHaveBeenCalledOnce();
	});
});

describe('shortcutBindingToAccelerator', () => {
	it('maps a bare space key to the Space accelerator', () => {
		expect(shortcutBindingToAccelerator({ command: true, alt: true, key: ' ' })).toBe(
			'CommandOrControl+Alt+Space'
		);
	});

	it('keeps letter keys upper-cased', () => {
		expect(shortcutBindingToAccelerator({ command: true, shift: true, key: 'l' })).toBe(
			'CommandOrControl+Shift+L'
		);
	});
});
