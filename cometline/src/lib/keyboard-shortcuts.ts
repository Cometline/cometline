import { currentRuntimePlatform, type RuntimePlatform } from './platform.js';

export type ShortcutAction =
	| 'toggleSidebar'
	| 'openSettings'
	| 'newChat'
	| 'toggleMiniWindow'
	| 'stopResponse'
	| 'sendMessage'
	| 'insertNewline'
	| 'closeSettings'
	| 'findInSession'
	| 'focusSearch'
	| 'previousSession'
	| 'nextSession'
	| 'previousSpace'
	| 'nextSpace'
	| 'toggleWorkspacePanel'
	| 'openWebSearch'
	| 'openGitPanel'
	| 'openWikiPanel'
	| 'openWorkspacePanel'
	| 'openFileSearch'
	| 'openTerminal'
	| 'navigateBack'
	| 'navigateForward'
	| 'openJobs'
	| 'openSkillDrafts'
	| 'openGallery'
	| 'openUsage'
	| 'openInbox'
	| 'cycleReasoningEffort'
	| 'recentSession';

export interface ShortcutBinding {
	key: string;
	command?: boolean;
	ctrl?: boolean;
	meta?: boolean;
	alt?: boolean;
	shift?: boolean;
}

export type ShortcutCategory = 'chats' | 'composer' | 'panels' | 'settings';

export interface ShortcutCategoryDefinition {
	id: ShortcutCategory;
	title: string;
	description: string;
}

export interface KeyboardShortcutDefinition {
	id: ShortcutAction;
	label: string;
	category: ShortcutCategory;
	defaultBinding: ShortcutBinding;
	/**
	 * Default used on Linux/Windows when the macOS default would collide once
	 * ⌘ becomes Ctrl (e.g. ⌘T new chat vs ⌃T reasoning effort, ⌃C stop vs copy).
	 * Stop response is Escape there; it only applies while a response is running
	 * and yields to dialogs, menus, settings, and the terminal (see stop-shortcut.ts).
	 */
	nonMacDefaultBinding?: ShortcutBinding;
}

export type KeyboardShortcuts = Partial<Record<ShortcutAction, ShortcutBinding>>;

export const SHORTCUT_CATEGORIES: ShortcutCategoryDefinition[] = [
	{
		id: 'chats',
		title: 'Chats',
		description: 'Start and move between conversations.'
	},
	{
		id: 'composer',
		title: 'Composer',
		description: 'Send messages and control the active response.'
	},
	{
		id: 'panels',
		title: 'Panels',
		description: 'Show, hide, and open side panels.'
	},
	{
		id: 'settings',
		title: 'Settings',
		description: 'Open and dismiss the settings window.'
	}
];

export const SHORTCUT_DEFINITIONS: KeyboardShortcutDefinition[] = [
	{
		id: 'newChat',
		label: 'New chat',
		category: 'chats',
		defaultBinding: { command: true, key: 't' }
	},
	{
		id: 'toggleMiniWindow',
		label: 'Toggle mini window',
		category: 'chats',
		defaultBinding: { command: true, shift: true, key: 'l' },
		// Registered as a global shortcut; Ctrl+Shift+L is taken by editors
		// (VS Code multi-cursor) and Ctrl+Alt+L locks the screen on many desktops.
		nonMacDefaultBinding: { command: true, alt: true, key: ' ' }
	},
	{
		id: 'previousSession',
		label: 'Previous chat',
		category: 'chats',
		defaultBinding: { ctrl: true, meta: true, key: 'ArrowUp' },
		nonMacDefaultBinding: { ctrl: true, meta: false, key: 'PageUp' }
	},
	{
		id: 'nextSession',
		label: 'Next chat',
		category: 'chats',
		defaultBinding: { ctrl: true, meta: true, key: 'ArrowDown' },
		nonMacDefaultBinding: { ctrl: true, meta: false, key: 'PageDown' }
	},
	{
		id: 'previousSpace',
		label: 'Previous space',
		category: 'chats',
		defaultBinding: { command: true, alt: true, key: 'ArrowLeft' }
	},
	{
		id: 'nextSpace',
		label: 'Next space',
		category: 'chats',
		defaultBinding: { command: true, alt: true, key: 'ArrowRight' }
	},
	{
		id: 'recentSession',
		label: 'Return to recent chat',
		category: 'chats',
		defaultBinding: { command: true, shift: true, key: 'd' }
	},
	{
		id: 'findInSession',
		label: 'Find in current chat',
		category: 'chats',
		defaultBinding: { command: true, key: 'f' }
	},
	{
		id: 'focusSearch',
		label: 'Search chats',
		category: 'chats',
		defaultBinding: { command: true, shift: true, key: 'f' }
	},
	{
		id: 'sendMessage',
		label: 'Send message',
		category: 'composer',
		defaultBinding: { key: 'Enter', shift: false }
	},
	{
		id: 'insertNewline',
		label: 'Insert newline in composer',
		category: 'composer',
		defaultBinding: { key: 'Enter', shift: true }
	},
	{
		id: 'stopResponse',
		label: 'Stop response',
		category: 'composer',
		defaultBinding: { ctrl: true, meta: false, key: 'c' },
		nonMacDefaultBinding: { key: 'Escape' }
	},
	{
		id: 'cycleReasoningEffort',
		label: 'Cycle reasoning effort',
		category: 'composer',
		defaultBinding: { ctrl: true, meta: false, key: 't' },
		nonMacDefaultBinding: { ctrl: false, meta: false, alt: true, key: 't' }
	},
	{
		id: 'toggleSidebar',
		label: 'Toggle sidebar',
		category: 'panels',
		defaultBinding: { command: true, key: 'b' }
	},
	{
		id: 'toggleWorkspacePanel',
		label: 'Toggle workspace panel',
		category: 'panels',
		defaultBinding: { command: true, alt: true, key: 'b' }
	},
	{
		id: 'openWebSearch',
		label: 'New web tab',
		category: 'panels',
		defaultBinding: { command: true, key: 'o' }
	},
	{
		id: 'openGitPanel',
		label: 'Open git changes',
		category: 'panels',
		defaultBinding: { command: true, shift: true, key: 'g' }
	},
	{
		id: 'openWikiPanel',
		label: 'Open wiki files',
		category: 'panels',
		defaultBinding: { command: true, key: 'k' }
	},
	{
		id: 'openWorkspacePanel',
		label: 'Open workspace files',
		category: 'panels',
		defaultBinding: { command: true, key: 'l' }
	},
	{
		id: 'openFileSearch',
		label: 'Search files',
		category: 'panels',
		defaultBinding: { command: true, key: 'p' }
	},
	{
		id: 'openTerminal',
		label: 'Open terminal',
		category: 'panels',
		defaultBinding: { command: true, key: 'j' }
	},
	{
		id: 'navigateBack',
		label: 'Back (web page or recent chat)',
		category: 'panels',
		defaultBinding: { command: true, key: '[' }
	},
	{
		id: 'navigateForward',
		label: 'Forward (web page or recent chat)',
		category: 'panels',
		defaultBinding: { command: true, key: ']' }
	},
	{
		id: 'openJobs',
		label: 'Open jobs (repeat to cycle views)',
		category: 'panels',
		defaultBinding: { command: true, key: '1' }
	},
	{
		id: 'openSkillDrafts',
		label: 'Open skills (repeat to cycle tabs)',
		category: 'panels',
		defaultBinding: { command: true, key: '2' }
	},
	{
		id: 'openGallery',
		label: 'Open gallery',
		category: 'panels',
		defaultBinding: { command: true, key: '3' }
	},
	{
		id: 'openUsage',
		label: 'Open usage',
		category: 'panels',
		defaultBinding: { command: true, key: '4' }
	},
	{
		id: 'openInbox',
		label: 'Open inbox',
		category: 'panels',
		defaultBinding: { command: true, key: '5' }
	},
	{
		id: 'openSettings',
		label: 'Open settings',
		category: 'settings',
		defaultBinding: { command: true, key: ',' }
	},
	{
		id: 'closeSettings',
		label: 'Close settings',
		category: 'settings',
		defaultBinding: { key: 'Escape' }
	}
];

export function shortcutsByCategory(): Array<{
	category: ShortcutCategoryDefinition;
	shortcuts: KeyboardShortcutDefinition[];
}> {
	return SHORTCUT_CATEGORIES.map((category) => ({
		category,
		shortcuts: SHORTCUT_DEFINITIONS.filter((def) => def.category === category.id)
	}));
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta']);
const UNRELIABLE_KEY_VALUES = new Set(['', 'Process', 'Unidentified', 'Dead']);

const CODE_KEY_MAP: Record<string, string> = {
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

function keyMatches(a: string, b: string): boolean {
	return a === b || a.toLowerCase() === b.toLowerCase();
}

function hasShortcutModifier(event: KeyboardEvent): boolean {
	return event.ctrlKey || event.metaKey || event.altKey;
}

export function keyFromKeyboardCode(code: string | undefined): string | null {
	if (!code) return null;
	const letter = code.match(/^Key([A-Z])$/);
	if (letter) return letter[1].toLowerCase();
	const digit = code.match(/^Digit([0-9])$/);
	if (digit) return digit[1];
	const fn = code.match(/^F([1-9]|1[0-9]|2[0-4])$/);
	if (fn) return code.toUpperCase();
	return CODE_KEY_MAP[code] ?? null;
}

function isUnreliableKey(key: string): boolean {
	return UNRELIABLE_KEY_VALUES.has(key);
}

function shortcutEventKey(event: KeyboardEvent): string {
	const codeKey = keyFromKeyboardCode(event.code);
	if (
		codeKey &&
		(hasShortcutModifier(event) || isUnreliableKey(event.key) || event.isComposing)
	) {
		return codeKey;
	}
	return event.key;
}

/**
 * Plain Ctrl chords that a focused terminal keeps for the shell (readline and
 * job control). Any other Ctrl chord is an app shortcut even inside the
 * terminal, so Ctrl+W deletes a word there and closes the window elsewhere.
 */
export const TERMINAL_CTRL_KEYS: readonly string[] = [
	...'c d z w r l u k a e'.split(' '), // signals, word/line editing, search, clear
	...'b f p n h y x g'.split(' ') // cursor/history movement, backspace, yank, prefix, cancel
];

/**
 * Off macOS, a plain Ctrl+<key> from the whitelist typed into the integrated
 * terminal goes to the shell instead of the app. Chords with Shift, Alt, or
 * Meta, and Ctrl chords outside the whitelist, still reach the app.
 */
export function isTerminalPassthroughKey(
	event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'target'>,
	platform: RuntimePlatform = currentRuntimePlatform()
): boolean {
	if (platform === 'mac') return false;
	if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
	if (!TERMINAL_CTRL_KEYS.includes(String(event.key).toLowerCase())) return false;
	const target = event.target as { closest?: (selector: string) => unknown } | null;
	return Boolean(target && typeof target.closest === 'function' && target.closest('.xterm'));
}

export function defaultBindingFor(
	def: KeyboardShortcutDefinition,
	platform: RuntimePlatform = currentRuntimePlatform()
): ShortcutBinding {
	return {
		...(platform === 'other' && def.nonMacDefaultBinding
			? def.nonMacDefaultBinding
			: def.defaultBinding)
	};
}

export function defaultKeyboardShortcuts(
	platform: RuntimePlatform = currentRuntimePlatform()
): KeyboardShortcuts {
	return Object.fromEntries(
		SHORTCUT_DEFINITIONS.map((def) => [def.id, defaultBindingFor(def, platform)])
	) as KeyboardShortcuts;
}

function sameBinding(a: ShortcutBinding, b: ShortcutBinding): boolean {
	return (
		a.key === b.key &&
		a.command === b.command &&
		a.ctrl === b.ctrl &&
		a.meta === b.meta &&
		a.alt === b.alt &&
		a.shift === b.shift
	);
}

/**
 * Settings files store the full shortcut map, so one copied from a Mac carries
 * the macOS defaults. Off macOS, a binding still equal to the macOS default is
 * replaced by this platform's default; bindings the user changed are kept.
 */
export function normalizeKeyboardShortcuts(
	saved: KeyboardShortcuts | undefined,
	platform: RuntimePlatform = currentRuntimePlatform()
): KeyboardShortcuts {
	const defaults = defaultKeyboardShortcuts(platform);
	if (!saved || typeof saved !== 'object') return defaults;

	const next: KeyboardShortcuts = { ...defaults };
	for (const def of SHORTCUT_DEFINITIONS) {
		const binding = saved[def.id];
		if (binding && typeof binding === 'object' && typeof binding.key === 'string') {
			const restored: ShortcutBinding = {
				key: binding.key,
				...(typeof binding.command === 'boolean' && { command: binding.command }),
				...(typeof binding.ctrl === 'boolean' && { ctrl: binding.ctrl }),
				...(typeof binding.meta === 'boolean' && { meta: binding.meta }),
				...(typeof binding.alt === 'boolean' && { alt: binding.alt }),
				...(typeof binding.shift === 'boolean' && { shift: binding.shift })
			};
			const macDefault = platform === 'other' && sameBinding(restored, def.defaultBinding);
			if (!macDefault) next[def.id] = restored;
		}
	}
	return next;
}

// ⌘W on macOS, Ctrl+W elsewhere. Off macOS the main window's renderer owns it
// (the main process cannot tell whether the terminal is focused).
export function isCloseWindowKey(event: KeyboardEvent) {
	const primary =
		currentRuntimePlatform() === 'mac'
			? event.metaKey && !event.ctrlKey
			: event.ctrlKey && !event.metaKey;
	return primary && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'w';
}

export function matchesShortcut(
	event: KeyboardEvent,
	binding: ShortcutBinding | undefined
): boolean {
	if (!binding) return false;
	if (!keyMatches(shortcutEventKey(event), binding.key)) return false;

	const expectsCommand = binding.command ?? false;
	if (expectsCommand) {
		const hasCommand = event.ctrlKey || event.metaKey;
		if (!hasCommand) return false;
		// ⌘-style bindings must not swallow ⌃⌘ chords (e.g. macOS ⌃⌘F fullscreen).
		if (binding.ctrl !== true && event.ctrlKey && event.metaKey) return false;
		if (binding.alt !== undefined ? binding.alt !== event.altKey : event.altKey) return false;
		if (binding.shift !== undefined ? binding.shift !== event.shiftKey : event.shiftKey)
			return false;
		return true;
	}

	if (binding.ctrl !== undefined && binding.ctrl !== event.ctrlKey) return false;
	if (binding.meta !== undefined && binding.meta !== event.metaKey) return false;
	if (binding.alt !== undefined && binding.alt !== event.altKey) return false;
	if (binding.shift !== undefined && binding.shift !== event.shiftKey) return false;
	return true;
}

export type ReloadShortcutInput = {
	key?: string;
	code?: string;
	meta?: boolean;
	control?: boolean;
	alt?: boolean;
	shift?: boolean;
	isComposing?: boolean;
};

/**
 * Cmd+R (macOS) / Ctrl+R (elsewhere). Requires exactly one of meta/control.
 * Bare R must never match — used for app refresh confirm.
 */
export function isReloadShortcut(input: ReloadShortcutInput): boolean {
	if (input.isComposing) return false;
	if (input.alt === true || input.shift === true) return false;
	const hasMeta = input.meta === true;
	const hasControl = input.control === true;
	// Require a primary modifier first so a bare "r" can never match.
	if (hasMeta === hasControl) return false;
	const code = input.code ?? '';
	const key = String(input.key ?? '').toLowerCase();
	if (code !== 'KeyR' && key !== 'r') return false;
	return true;
}

export function captureShortcut(event: KeyboardEvent): ShortcutBinding | null {
	if (MODIFIER_KEYS.has(event.key)) return null;

	const hasCtrl = event.ctrlKey;
	const hasMeta = event.metaKey;
	const hasAlt = event.altKey;
	const hasShift = event.shiftKey;
	const capturedKey =
		hasCtrl || hasMeta || hasAlt ? (keyFromKeyboardCode(event.code) ?? event.key) : event.key;
	const binding: ShortcutBinding = { key: capturedKey };

	if (hasAlt) binding.alt = true;
	if (hasShift) {
		binding.shift = true;
	} else if (!hasCtrl && !hasMeta && !hasAlt && keyMatches(event.key, 'Enter')) {
		binding.shift = false;
	}

	if (hasMeta && !hasCtrl) {
		binding.command = true;
		return binding;
	}

	if (hasCtrl && !hasMeta) {
		binding.ctrl = true;
		binding.meta = false;
		return binding;
	}

	if (hasCtrl && hasMeta) {
		binding.ctrl = true;
		binding.meta = true;
	}

	return binding;
}

export function formatShortcut(binding: ShortcutBinding | undefined): string {
	if (!binding) return 'None';
	const isMac = navigator.platform.toLowerCase().includes('mac');
	const parts: string[] = [];

	if (binding.command) {
		parts.push(isMac ? '⌘' : 'Ctrl');
		if (binding.alt) parts.push(isMac ? '⌥' : 'Alt');
	} else {
		if (binding.ctrl) parts.push(isMac ? '⌃' : 'Ctrl');
		if (binding.meta) parts.push(isMac ? '⌘' : 'Win');
		if (binding.alt) parts.push(isMac ? '⌥' : 'Alt');
	}
	if (binding.shift) parts.push(isMac ? '⇧' : 'Shift');

	const key = binding.key === ' ' ? 'Space' : binding.key;
	parts.push(key);

	return parts.join(isMac ? ' ' : ' + ');
}

export function isDefaultBinding(
	action: ShortcutAction,
	binding: ShortcutBinding | undefined
): boolean {
	if (!binding) return false;
	const def = SHORTCUT_DEFINITIONS.find((d) => d.id === action);
	if (!def) return false;
	return sameBinding(binding, defaultBindingFor(def));
}

export type CommandEnterModifiers = {
	shift: boolean;
	alt: boolean;
	control: boolean;
};

export type CommandEnterSignal = CommandEnterModifiers & {
	purpose: 'capture' | 'submit';
};

export function commandEnterBinding(modifiers: CommandEnterModifiers): ShortcutBinding {
	return {
		key: 'Enter',
		command: true,
		...(modifiers.shift ? { shift: true } : {}),
		...(modifiers.alt ? { alt: true } : {}),
		...(modifiers.control ? { ctrl: true } : {})
	};
}

export function matchesCommandEnter(
	binding: ShortcutBinding | undefined,
	modifiers: CommandEnterModifiers
): boolean {
	if (!binding?.command || !keyMatches(binding.key, 'Enter')) return false;
	if (Boolean(binding.shift) !== modifiers.shift) return false;
	if (Boolean(binding.alt) !== modifiers.alt) return false;
	if (Boolean(binding.ctrl) !== modifiers.control) return false;
	return !binding.meta;
}

type MetaEnterInput = {
	type?: string;
	key?: string;
	code?: string;
	meta?: boolean;
	control?: boolean;
	alt?: boolean;
	shift?: boolean;
	isComposing?: boolean;
	isAutoRepeat?: boolean;
};

function isMetaEnter(input: MetaEnterInput): boolean {
	const key = String(input.key ?? '');
	const code = input.code ?? '';
	return key === 'Enter' || code === 'Enter' || code === 'NumpadEnter';
}

export function swallowedMetaEnterAction(
	input: MetaEnterInput,
	platform: string
): 'ignore' | 'consume' | CommandEnterModifiers {
	if (platform !== 'darwin' || input.meta !== true || input.isComposing || !isMetaEnter(input)) {
		return 'ignore';
	}
	if (input.type !== 'keyDown' || input.isAutoRepeat) return 'consume';
	return {
		shift: input.shift === true,
		alt: input.alt === true,
		control: input.control === true
	};
}
