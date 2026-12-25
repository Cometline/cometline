import { app, globalShortcut, type Event, type Input, type WebContents } from 'electron';
import {
	type KeyboardShortcuts,
	type ShortcutAction,
	type ShortcutBinding,
	type CommandEnterModifiers,
	isReloadShortcut,
	matchesCommandEnter,
	swallowedMetaEnterAction
} from '../../../src/lib/keyboard-shortcuts.js';
import { EVENT_CHANNELS } from '../shared/ipc-channels.js';
import type { ShellWindowContext } from './runtime-context.js';

const UNRELIABLE_SHORTCUT_KEYS = new Set(['', 'Process', 'Unidentified', 'Dead']);
const SHORTCUT_CODE_KEY_MAP: Record<string, string> = {
	Comma: ',',
	Period: '.',
	Slash: '/',
	Backslash: '\\',
	Semicolon: ';',
	Quote: "'",
	BracketLeft: '[',
	BracketRight: ']',
	Minus: '-',
	Equal: '=',
	Backquote: '`',
	Space: ' ',
	ArrowUp: 'ArrowUp',
	ArrowDown: 'ArrowDown',
	ArrowLeft: 'ArrowLeft',
	ArrowRight: 'ArrowRight',
	Enter: 'Enter',
	Escape: 'Escape',
	Tab: 'Tab',
	Backspace: 'Backspace',
	Delete: 'Delete'
};

interface RouteSignals {
	closeInbox(): void;
	closeWorkspacePanel(): void;
	requestCloseWindow(): void;
	requestReload(): void;
	sendNavigateSession(direction: 'prev' | 'next'): void;
	sendShortcutAction(action: ShortcutAction): void;
}

interface ShortcutCoordinatorDependencies {
	context: ShellWindowContext;
	getShortcuts(): KeyboardShortcuts;
	routeSignals: RouteSignals;
	showSettingsWindow(): Promise<void>;
	toggleMiniWindow(): Promise<void>;
	hideMainWindow(): void;
	hideMiniWindow(): void;
	hideSettingsWindow(): void;
	platform?: string;
}

function shortcutKeyMatches(a: string, b: string) {
	return a === b || String(a).toLowerCase() === String(b).toLowerCase();
}

function keyFromInputCode(code: string | undefined) {
	if (!code) return null;
	const letter = code.match(/^Key([A-Z])$/);
	if (letter) return letter[1].toLowerCase();
	const digit = code.match(/^Digit([0-9])$/);
	if (digit) return digit[1];
	const fn = code.match(/^F([1-9]|1[0-9]|2[0-4])$/);
	if (fn) return code.toUpperCase();
	return SHORTCUT_CODE_KEY_MAP[code] ?? null;
}

function shortcutInputKey(input: Input) {
	const codeKey = keyFromInputCode(input.code);
	if (
		codeKey &&
		(input.control ||
			input.meta ||
			input.alt ||
			UNRELIABLE_SHORTCUT_KEYS.has(input.key) ||
			input.isComposing)
	) {
		return codeKey;
	}
	return input.key;
}

function matchesInputShortcut(input: Input, binding: ShortcutBinding | undefined) {
	if (input.type !== 'keyDown' || !binding?.key) return false;
	if (!shortcutKeyMatches(shortcutInputKey(input), binding.key)) return false;

	const expectsCommand = binding.command ?? false;
	if (expectsCommand) {
		if (!(input.control || input.meta)) return false;
		if (binding.ctrl !== true && input.control && input.meta) return false;
		if (binding.alt !== undefined ? binding.alt !== input.alt : input.alt) return false;
		if (binding.shift !== undefined ? binding.shift !== input.shift : input.shift) return false;
		return true;
	}

	if (binding.ctrl !== undefined && binding.ctrl !== input.control) return false;
	if (binding.meta !== undefined && binding.meta !== input.meta) return false;
	if (binding.alt !== undefined && binding.alt !== input.alt) return false;
	if (binding.shift !== undefined && binding.shift !== input.shift) return false;
	return true;
}

export function shortcutBindingToAccelerator(binding: ShortcutBinding | undefined) {
	if (!binding?.key) return '';
	const modifiers: string[] = [];
	if (binding.command) modifiers.push('CommandOrControl');
	if (binding.ctrl) modifiers.push('Control');
	if (binding.meta) modifiers.push('Meta');
	if (binding.alt) modifiers.push('Alt');
	if (binding.shift) modifiers.push('Shift');
	const rawKey = String(binding.key);
	// A bare space must survive trim() so it maps to the Space accelerator.
	const normalized = rawKey === ' ' ? ' ' : rawKey.trim();
	const named: Record<string, string> = {
		ArrowUp: 'Up',
		ArrowDown: 'Down',
		ArrowLeft: 'Left',
		ArrowRight: 'Right',
		',': 'Comma',
		'.': 'Period',
		Escape: 'Escape',
		Esc: 'Escape',
		Enter: 'Enter',
		Space: 'Space',
		' ': 'Space'
	};
	const key =
		named[normalized] ??
		(/^F\d{1,2}$/i.test(normalized)
			? normalized.toUpperCase()
			: normalized.length === 1
				? normalized.toUpperCase()
				: normalized);
	if (!key) return '';
	return [...modifiers, key].join('+');
}

export function createShortcutCoordinator(dependencies: ShortcutCoordinatorDependencies) {
	const {
		context,
		getShortcuts,
		routeSignals,
		showSettingsWindow,
		toggleMiniWindow,
		hideMainWindow,
		hideMiniWindow,
		hideSettingsWindow
	} = dependencies;
	const platform = dependencies.platform ?? process.platform;
	let registeredMiniWindowShortcut = '';

	// ⌘W on macOS, Ctrl+W elsewhere. The main window's own renderer owns Ctrl+W
	// off macOS (`rendererOwnsClose`) because only it knows whether the terminal,
	// where Ctrl+W deletes a word, has focus.
	function handleCloseWindowShortcut(
		event: Event,
		input: Input,
		onCloseWindow: () => void,
		closesMainWindow = false,
		rendererOwnsClose = false
	) {
		const primary =
			platform === 'darwin'
				? input.meta && !input.control
				: input.control && !input.meta && !rendererOwnsClose;
		const isCloseWindowShortcut =
			input.type === 'keyDown' &&
			primary &&
			!input.alt &&
			!input.shift &&
			input.key?.toLowerCase() === 'w';
		if (!isCloseWindowShortcut) return false;
		event.preventDefault();
		if (closesMainWindow) {
			if (context.getInboxOpen()) {
				routeSignals.closeInbox();
				return true;
			}
			if (context.getWorkspacePanelOpen()) {
				routeSignals.closeWorkspacePanel();
				return true;
			}
			routeSignals.requestCloseWindow();
			return true;
		}
		onCloseWindow();
		return true;
	}

	function handleReloadShortcut(event: Event, input: Input) {
		if (input.type !== 'keyDown') return false;
		if (
			!isReloadShortcut({
				key: input.key,
				code: input.code,
				meta: input.meta,
				control: input.control,
				alt: input.alt,
				shift: input.shift,
				isComposing: input.isComposing
			})
		) {
			return false;
		}
		event.preventDefault();
		routeSignals.requestReload();
		return true;
	}

	function deliverCommandEnter(webContents: WebContents, modifiers: CommandEnterModifiers) {
		if (webContents.isDestroyed()) return;
		const signal = {
			...modifiers,
			purpose: context.getShortcutCaptureActive() ? ('capture' as const) : ('submit' as const)
		};
		if (
			signal.purpose === 'submit' &&
			!matchesCommandEnter(getShortcuts().sendMessage, modifiers)
		) {
			return;
		}
		webContents.send(EVENT_CHANNELS.onCommandEnter, signal);
	}

	function attachWindowShortcuts(
		webContents: WebContents,
		options: {
			onCloseWindow: () => void;
			includeSessionNavigation?: boolean;
			includeSettingsShortcut?: boolean;
			includeCloseSettingsShortcut?: boolean;
			closesMainWindow?: boolean;
			includeReloadShortcut?: boolean;
		}
	) {
		webContents.on('before-input-event', (event, input) => {
			const swallowed = swallowedMetaEnterAction(input, platform);
			if (swallowed !== 'ignore') {
				event.preventDefault();
				if (swallowed !== 'consume') deliverCommandEnter(webContents, swallowed);
				return;
			}

			if (
				handleCloseWindowShortcut(
					event,
					input,
					options.onCloseWindow,
					options.closesMainWindow,
					options.closesMainWindow
				)
			) {
				return;
			}

			// Off macOS the renderer owns Ctrl+R so a focused terminal can keep
			// readline's reverse-search; macOS must own ⌘R here (see app menu).
			if (
				options.includeReloadShortcut &&
				platform === 'darwin' &&
				handleReloadShortcut(event, input)
			) {
				return;
			}

			const shortcuts = getShortcuts();
			if (
				options.includeCloseSettingsShortcut &&
				!context.getShortcutCaptureActive() &&
				matchesInputShortcut(input, shortcuts.closeSettings)
			) {
				event.preventDefault();
				options.onCloseWindow();
				return;
			}
			if (
				options.includeSettingsShortcut &&
				matchesInputShortcut(input, shortcuts.openSettings)
			) {
				event.preventDefault();
				void showSettingsWindow();
				return;
			}

			if (!options.includeSessionNavigation) return;
			if (context.getShortcutCaptureActive() || context.getSessionNavigationSuspended())
				return;
			if (matchesInputShortcut(input, shortcuts.previousSession)) {
				event.preventDefault();
				routeSignals.sendNavigateSession('prev');
				return;
			}
			if (matchesInputShortcut(input, shortcuts.nextSession)) {
				event.preventDefault();
				routeSignals.sendNavigateSession('next');
				return;
			}
			for (const action of ['previousSpace', 'nextSpace'] as const) {
				if (!matchesInputShortcut(input, shortcuts[action])) continue;
				event.preventDefault();
				routeSignals.sendShortcutAction(action);
				return;
			}
		});
	}

	function attachMainWindowShortcuts(webContents: WebContents) {
		attachWindowShortcuts(webContents, {
			onCloseWindow: hideMainWindow,
			includeSessionNavigation: true,
			closesMainWindow: true,
			includeReloadShortcut: true
		});
	}

	function attachMiniWindowShortcuts(webContents: WebContents) {
		attachWindowShortcuts(webContents, {
			onCloseWindow: hideMiniWindow,
			includeSettingsShortcut: true
		});
	}

	function attachSettingsWindowShortcuts(webContents: WebContents) {
		attachWindowShortcuts(webContents, {
			onCloseWindow: hideSettingsWindow,
			includeCloseSettingsShortcut: true
		});
	}

	function handleWorkspacePanelGuestShortcuts(event: Event, input: Input) {
		if (handleCloseWindowShortcut(event, input, hideMainWindow, true)) return true;
		if (handleReloadShortcut(event, input)) return true;
		if (context.getShortcutCaptureActive()) return false;
		const shortcuts = getShortcuts();
		const forwardActions: ShortcutAction[] = [
			'toggleSidebar',
			'openWebSearch',
			'openGitPanel',
			'openWikiPanel',
			'openWorkspacePanel',
			'openFileSearch',
			'openTerminal',
			'toggleWorkspacePanel',
			'navigateBack',
			'navigateForward',
			'openSettings',
			'newChat',
			'findInSession',
			'focusSearch',
			'openJobs',
			'openSkillDrafts',
			'openGallery',
			'openUsage',
			'openInbox',
			'recentSession'
		];
		for (const action of forwardActions) {
			if (matchesInputShortcut(input, shortcuts[action])) {
				event.preventDefault();
				routeSignals.sendShortcutAction(action);
				return true;
			}
		}

		if (context.getSessionNavigationSuspended()) return false;
		for (const action of [
			'previousSession',
			'nextSession',
			'previousSpace',
			'nextSpace'
		] as const) {
			if (!matchesInputShortcut(input, shortcuts[action])) continue;
			event.preventDefault();
			routeSignals.sendShortcutAction(action);
			return true;
		}
		return false;
	}

	function attachWebviewPanelShortcuts(webContents: WebContents) {
		webContents.on('before-input-event', (event, input) => {
			handleWorkspacePanelGuestShortcuts(event, input);
		});
	}

	function refreshGlobalShortcuts() {
		if (!app.isReady()) return;
		if (registeredMiniWindowShortcut) {
			globalShortcut.unregister(registeredMiniWindowShortcut);
			registeredMiniWindowShortcut = '';
		}
		const accelerator = shortcutBindingToAccelerator(getShortcuts().toggleMiniWindow);
		if (!accelerator) return;
		const registered = globalShortcut.register(accelerator, () => {
			if (context.getShortcutCaptureActive()) return;
			void toggleMiniWindow();
		});
		if (!registered) {
			console.warn(`Failed to register mini window shortcut: ${accelerator}`);
			return;
		}
		registeredMiniWindowShortcut = accelerator;
	}

	return {
		deliverCommandEnter,
		attachMainWindowShortcuts,
		attachMiniWindowShortcuts,
		attachSettingsWindowShortcuts,
		attachWebviewPanelShortcuts,
		refreshGlobalShortcuts,
		unregisterAll: () => globalShortcut.unregisterAll()
	};
}
