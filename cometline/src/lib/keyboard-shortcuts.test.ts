import { describe, expect, it } from 'vitest';
import {
	captureShortcut,
	commandEnterBinding,
	defaultBindingFor,
	defaultKeyboardShortcuts,
	SHORTCUT_DEFINITIONS,
	matchesCommandEnter,
	isReloadShortcut,
	isTerminalPassthroughKey,
	TERMINAL_CTRL_KEYS,
	matchesShortcut,
	normalizeKeyboardShortcuts
} from './keyboard-shortcuts';

function keyEvent(init: {
	key: string;
	code?: string;
	ctrlKey?: boolean;
	metaKey?: boolean;
	altKey?: boolean;
	shiftKey?: boolean;
	isComposing?: boolean;
}): KeyboardEvent {
	return {
		key: init.key,
		code: init.code ?? '',
		ctrlKey: init.ctrlKey ?? false,
		metaKey: init.metaKey ?? false,
		altKey: init.altKey ?? false,
		shiftKey: init.shiftKey ?? false,
		isComposing: init.isComposing ?? false
	} as KeyboardEvent;
}

describe('keyboard-shortcuts', () => {
	it('captureShortcut preserves Option with Command on Mac', () => {
		const binding = captureShortcut(keyEvent({ key: 'ArrowUp', metaKey: true, altKey: true }));
		expect(binding).toEqual({ key: 'ArrowUp', alt: true, command: true });
	});

	it('keeps ⌘⌥ session navigation bindings when normalizing saved settings', () => {
		const normalized = normalizeKeyboardShortcuts({
			previousSession: { command: true, alt: true, key: 'ArrowUp' },
			nextSession: { command: true, alt: true, key: 'ArrowDown' }
		});
		expect(normalized.previousSession).toEqual({
			command: true,
			alt: true,
			key: 'ArrowUp'
		});
		expect(normalized.nextSession).toEqual({
			command: true,
			alt: true,
			key: 'ArrowDown'
		});
	});

	it('matches ⌘⌥ session navigation shortcuts', () => {
		const binding = { command: true, alt: true, key: 'ArrowUp' };
		expect(
			matchesShortcut(keyEvent({ key: 'ArrowUp', metaKey: true, altKey: true }), binding)
		).toBe(true);
		expect(
			matchesShortcut(keyEvent({ key: 'ArrowUp', metaKey: true, altKey: false }), binding)
		).toBe(false);
	});

	it('matches modifier shortcuts by physical code for IME sentinel keys', () => {
		expect(
			matchesShortcut(keyEvent({ key: 'Process', code: 'KeyT', metaKey: true }), {
				command: true,
				key: 't'
			})
		).toBe(true);
		expect(
			matchesShortcut(
				keyEvent({ key: 'Unidentified', code: 'KeyB', metaKey: true, altKey: true }),
				{ command: true, alt: true, key: 'b' }
			)
		).toBe(true);
	});

	it('matches macOS Option-produced characters by physical code', () => {
		expect(
			matchesShortcut(keyEvent({ key: '∫', code: 'KeyB', metaKey: true, altKey: true }), {
				command: true,
				alt: true,
				key: 'b'
			})
		).toBe(true);
	});

	it('does not treat Ctrl+Cmd as a lone command chord (macOS fullscreen, etc.)', () => {
		const focusSearch = { command: true, key: 'f' };
		expect(
			matchesShortcut(keyEvent({ key: 'f', code: 'KeyF', metaKey: true }), focusSearch)
		).toBe(true);
		expect(
			matchesShortcut(
				keyEvent({ key: 'f', code: 'KeyF', metaKey: true, ctrlKey: true }),
				focusSearch
			)
		).toBe(false);
	});

	it('matches session navigation by physical arrow code under IME', () => {
		expect(
			matchesShortcut(
				keyEvent({ key: 'Process', code: 'ArrowUp', ctrlKey: true, metaKey: true }),
				{
					ctrl: true,
					meta: true,
					key: 'ArrowUp'
				}
			)
		).toBe(true);
	});

	it('distinguishes send message from insert newline on Enter', () => {
		const send = { key: 'Enter', shift: false };
		const newline = { key: 'Enter', shift: true };
		expect(matchesShortcut(keyEvent({ key: 'Enter' }), send)).toBe(true);
		expect(matchesShortcut(keyEvent({ key: 'Enter', shiftKey: true }), send)).toBe(false);
		expect(matchesShortcut(keyEvent({ key: 'Enter', shiftKey: true }), newline)).toBe(true);
		expect(matchesShortcut(keyEvent({ key: 'Enter' }), newline)).toBe(false);
	});

	it('matches a Command+Enter send binding', () => {
		const binding = commandEnterBinding({ shift: false, alt: false, control: false });
		expect(binding).toEqual({ key: 'Enter', command: true });
		expect(matchesCommandEnter(binding, { shift: false, alt: false, control: false })).toBe(
			true
		);
		expect(
			matchesCommandEnter(
				{ key: 'Enter', shift: false },
				{ shift: false, alt: false, control: false }
			)
		).toBe(false);
	});

	it('captureShortcut records Command+Enter as the cross-platform command modifier', () => {
		const binding = captureShortcut(keyEvent({ key: 'Enter', code: 'Enter', metaKey: true }));
		expect(binding).toEqual({ key: 'Enter', command: true });
		expect(
			matchesShortcut(keyEvent({ key: 'Enter', code: 'Enter', metaKey: true }), binding!)
		).toBe(true);
		expect(matchesShortcut(keyEvent({ key: 'Enter', code: 'Enter' }), binding!)).toBe(false);
	});

	it('captureShortcut records shift false for plain Enter', () => {
		expect(captureShortcut(keyEvent({ key: 'Enter' }))).toEqual({
			key: 'Enter',
			shift: false
		});
		expect(captureShortcut(keyEvent({ key: 'Enter', shiftKey: true }))).toEqual({
			key: 'Enter',
			shift: true
		});
	});

	it('captureShortcut records physical key for modified Option characters', () => {
		expect(
			captureShortcut(keyEvent({ key: '∫', code: 'KeyB', metaKey: true, altKey: true }))
		).toEqual({
			key: 'b',
			alt: true,
			command: true
		});
	});

	it('includes openWebSearch default shortcut', () => {
		const normalized = normalizeKeyboardShortcuts({});
		expect(normalized.openWebSearch).toEqual({ command: true, key: 'o' });
	});

	it('defaults current-chat find to Cmd+F and chat search to Cmd+Shift+F', () => {
		const normalized = normalizeKeyboardShortcuts({});
		expect(normalized.findInSession).toEqual({ command: true, key: 'f' });
		expect(normalized.focusSearch).toEqual({ command: true, shift: true, key: 'f' });
	});

	it('includes openGitPanel default shortcut', () => {
		const normalized = normalizeKeyboardShortcuts({});
		expect(normalized.openGitPanel).toEqual({ command: true, shift: true, key: 'g' });
	});

	it('includes openWikiPanel and openWorkspacePanel default shortcuts', () => {
		const normalized = normalizeKeyboardShortcuts({});
		expect(normalized.openWikiPanel).toEqual({ command: true, key: 'k' });
		expect(normalized.openWorkspacePanel).toEqual({ command: true, key: 'l' });
	});

	it('includes openTerminal default shortcut', () => {
		const normalized = normalizeKeyboardShortcuts({});
		expect(normalized.openTerminal).toEqual({ command: true, key: 'j' });
	});

	it('includes shared navigate back/forward defaults', () => {
		const normalized = normalizeKeyboardShortcuts({});
		expect(normalized.navigateBack).toEqual({ command: true, key: '[' });
		expect(normalized.navigateForward).toEqual({ command: true, key: ']' });
	});

	it('includes jobs, skill drafts, gallery, usage, and inbox panel shortcuts', () => {
		const normalized = normalizeKeyboardShortcuts({});
		expect(normalized.openJobs).toEqual({ command: true, key: '1' });
		expect(normalized.openSkillDrafts).toEqual({ command: true, key: '2' });
		expect(normalized.openGallery).toEqual({ command: true, key: '3' });
		expect(normalized.openUsage).toEqual({ command: true, key: '4' });
		expect(normalized.openInbox).toEqual({ command: true, key: '5' });
	});

	it('includes return to recent chat default shortcut', () => {
		const normalized = normalizeKeyboardShortcuts({});
		expect(normalized.recentSession).toEqual({ command: true, shift: true, key: 'd' });
	});

	it('includes toggleMiniWindow default shortcut', () => {
		const normalized = normalizeKeyboardShortcuts({});
		expect(normalized.toggleMiniWindow).toEqual({ command: true, shift: true, key: 'l' });
	});

	it('includes openFileSearch default shortcut', () => {
		const normalized = normalizeKeyboardShortcuts({});
		expect(normalized.openFileSearch).toEqual({ command: true, key: 'p' });
	});

	it('defaults stop response to Ctrl+C while preserving a saved Cmd+C binding', () => {
		expect(normalizeKeyboardShortcuts({}).stopResponse).toEqual({
			ctrl: true,
			meta: false,
			key: 'c'
		});
		expect(
			normalizeKeyboardShortcuts({ stopResponse: { command: true, key: 'c' } }).stopResponse
		).toEqual({
			command: true,
			key: 'c'
		});
	});
});

describe('isReloadShortcut', () => {
	it('rejects bare R', () => {
		expect(isReloadShortcut({ key: 'r', code: 'KeyR' })).toBe(false);
		expect(isReloadShortcut({ key: 'R', code: 'KeyR' })).toBe(false);
		expect(isReloadShortcut({ key: 'r', code: 'KeyR', meta: false, control: false })).toBe(
			false
		);
	});

	it('accepts Cmd+R or Ctrl+R only', () => {
		expect(isReloadShortcut({ key: 'r', code: 'KeyR', meta: true })).toBe(true);
		expect(isReloadShortcut({ key: 'r', code: 'KeyR', control: true })).toBe(true);
		expect(isReloadShortcut({ key: 'r', code: 'KeyR', meta: true, control: true })).toBe(false);
	});

	it('rejects Shift/Alt/composing variants', () => {
		expect(isReloadShortcut({ key: 'r', code: 'KeyR', meta: true, shift: true })).toBe(false);
		expect(isReloadShortcut({ key: 'r', code: 'KeyR', meta: true, alt: true })).toBe(false);
		expect(isReloadShortcut({ key: 'r', code: 'KeyR', meta: true, isComposing: true })).toBe(
			false
		);
	});
});

describe('platform default shortcuts', () => {
	const stringify = (b: unknown) => JSON.stringify(b);

	it('keeps the historical macOS defaults', () => {
		const mac = defaultKeyboardShortcuts('mac');
		expect(mac.cycleReasoningEffort).toEqual({ ctrl: true, meta: false, key: 't' });
		expect(mac.stopResponse).toEqual({ ctrl: true, meta: false, key: 'c' });
		expect(mac.previousSpace).toEqual({ command: true, alt: true, key: 'ArrowLeft' });
		expect(mac.nextSpace).toEqual({ command: true, alt: true, key: 'ArrowRight' });
		expect(mac.previousSession).toEqual({ ctrl: true, meta: true, key: 'ArrowUp' });
		expect(mac.nextSession).toEqual({ ctrl: true, meta: true, key: 'ArrowDown' });
		expect(mac.toggleMiniWindow).toEqual({ command: true, shift: true, key: 'l' });
	});

	it('only overrides the four Linux/Windows shortcuts the mac keymap cannot share', () => {
		const mac = defaultKeyboardShortcuts('mac');
		const other = defaultKeyboardShortcuts('other');
		const changed = (Object.keys(mac) as Array<keyof typeof mac>)
			.filter((id) => stringify(mac[id]) !== stringify(other[id]))
			.sort();
		expect(changed).toEqual([
			'cycleReasoningEffort',
			'nextSession',
			'previousSession',
			'stopResponse',
			'toggleMiniWindow'
		]);
	});

	it('uses the Tom-approved Linux/Windows keymap', () => {
		const other = defaultKeyboardShortcuts('other');
		expect(other.stopResponse).toEqual({ key: 'Escape' });
		expect(other.cycleReasoningEffort).toEqual({
			ctrl: false,
			meta: false,
			alt: true,
			key: 't'
		});
		expect(other.toggleMiniWindow).toEqual({ command: true, alt: true, key: ' ' });
		expect(other.previousSession).toEqual({ ctrl: true, meta: false, key: 'PageUp' });
		expect(other.nextSession).toEqual({ ctrl: true, meta: false, key: 'PageDown' });
	});

	it('matches the Linux keymap without stealing neighbouring chords', () => {
		const other = defaultKeyboardShortcuts('other');
		const altT = keyEvent({ key: 't', code: 'KeyT', altKey: true });
		const ctrlT = keyEvent({ key: 't', code: 'KeyT', ctrlKey: true });
		const ctrlAltT = keyEvent({ key: 't', code: 'KeyT', ctrlKey: true, altKey: true });
		const ctrlC = keyEvent({ key: 'c', code: 'KeyC', ctrlKey: true });

		expect(matchesShortcut(altT, other.cycleReasoningEffort)).toBe(true);
		expect(matchesShortcut(altT, other.newChat)).toBe(false);
		expect(matchesShortcut(ctrlT, other.newChat)).toBe(true);
		expect(matchesShortcut(ctrlT, other.cycleReasoningEffort)).toBe(false);
		expect(matchesShortcut(ctrlAltT, other.cycleReasoningEffort)).toBe(false);
		expect(matchesShortcut(keyEvent({ key: 'Escape' }), other.stopResponse)).toBe(true);
		expect(matchesShortcut(ctrlC, other.stopResponse)).toBe(false);
	});

	it('resolves each definition to its platform default', () => {
		const def = SHORTCUT_DEFINITIONS.find((entry) => entry.id === 'stopResponse')!;
		expect(defaultBindingFor(def, 'mac')).toEqual(def.defaultBinding);
		expect(defaultBindingFor(def, 'other')).toEqual(def.nonMacDefaultBinding);
		const newChat = SHORTCUT_DEFINITIONS.find((entry) => entry.id === 'newChat')!;
		expect(defaultBindingFor(newChat, 'other')).toEqual(newChat.defaultBinding);
	});
});

describe('isTerminalPassthroughKey', () => {
	const inTerminal = { closest: (selector: string) => (selector === '.xterm' ? {} : null) };
	const outside = { closest: () => null };
	const key = (init: Partial<KeyboardEvent>) =>
		({
			key: 'c',
			ctrlKey: true,
			metaKey: false,
			altKey: false,
			shiftKey: false,
			target: inTerminal,
			...init
		}) as unknown as KeyboardEvent;

	it('lets the whitelisted readline/job-control chords reach a focused terminal', () => {
		for (const k of TERMINAL_CTRL_KEYS) {
			expect(isTerminalPassthroughKey(key({ key: k }), 'other')).toBe(true);
		}
		for (const k of 'czwrlukae') {
			expect(TERMINAL_CTRL_KEYS).toContain(k);
		}
		expect(isTerminalPassthroughKey(key({ key: 'W' }), 'other')).toBe(true);
	});

	it('keeps every other Ctrl chord on the app, even inside the terminal', () => {
		for (const k of ['t', 'j', 'o', 'q', 'm', 'PageUp', 'PageDown', '[', ',', '1']) {
			expect(isTerminalPassthroughKey(key({ key: k }), 'other')).toBe(false);
		}
	});

	it('keeps Shift/Alt/Meta chords, non-terminal targets, and macOS on the app', () => {
		expect(isTerminalPassthroughKey(key({ shiftKey: true }), 'other')).toBe(false);
		expect(isTerminalPassthroughKey(key({ altKey: true }), 'other')).toBe(false);
		expect(isTerminalPassthroughKey(key({ metaKey: true }), 'other')).toBe(false);
		expect(isTerminalPassthroughKey(key({ target: outside } as never), 'other')).toBe(false);
		expect(isTerminalPassthroughKey(key({ ctrlKey: false }), 'other')).toBe(false);
		expect(isTerminalPassthroughKey(key({}), 'mac')).toBe(false);
	});
});

describe('non-mac shortcut table has no collisions', () => {
	const other = defaultKeyboardShortcuts('other');
	const chord = (b: NonNullable<(typeof other)[keyof typeof other]>) => {
		const ctrl = Boolean(b.command || b.ctrl);
		return `${ctrl ? 'C' : ''}${b.meta ? 'M' : ''}${b.alt ? 'A' : ''}${b.shift ? 'S' : ''}+${b.key.toLowerCase()}`;
	};

	it('resolves to unique chords, except Escape which is context-gated', () => {
		const byChord = new Map<string, string[]>();
		for (const [id, binding] of Object.entries(other)) {
			byChord.set(chord(binding!), [...(byChord.get(chord(binding!)) ?? []), id]);
		}
		const shared = [...byChord.entries()].filter(([, ids]) => ids.length > 1);
		// Stop response yields to settings/dialogs/menus (stop-shortcut.ts), so it
		// may share Escape with Close settings; nothing else may share a chord.
		expect(shared).toEqual([['+escape', ['stopResponse', 'closeSettings']]]);
	});

	it('avoids reserved Linux/terminal chords and the Meta/Win key', () => {
		const chords = Object.values(other).map((b) => chord(b!));
		for (const reserved of ['C+c', 'C+v', 'C+x', 'C+w', 'C+q', 'C+a', 'C+z', 'CS+z', 'C+r']) {
			expect(chords).not.toContain(reserved);
		}
		expect(Object.values(other).some((b) => b?.meta)).toBe(false);
	});

	it('never binds a whitelisted terminal chord to an app shortcut that has no other way in', () => {
		// Whitelisted chords (e.g. Ctrl+K/L/B/F/P) are intentionally shadowed by the
		// shell while the terminal is focused; make that list explicit.
		const shadowed = Object.entries(other)
			.filter(([, b]) => b && b.command && !b.alt && !b.shift && b.key.length === 1)
			.map(([id, b]) => [id, b!.key.toLowerCase()] as const)
			.filter(([, k]) => TERMINAL_CTRL_KEYS.includes(k))
			.map(([id]) => id)
			.sort();
		expect(shadowed).toEqual([
			'findInSession',
			'openFileSearch',
			'openWikiPanel',
			'openWorkspacePanel',
			'toggleSidebar'
		]);
	});
});

describe('settings copied from a Mac', () => {
	it('moves untouched macOS bindings to the Linux defaults and keeps customized ones', () => {
		const fromMac = {
			...defaultKeyboardShortcuts('mac'),
			// The user changed these on the Mac; they must survive the move.
			newChat: { command: true, shift: true, key: 'n' },
			nextSession: { ctrl: true, meta: false, key: 'Tab' }
		};
		const linux = normalizeKeyboardShortcuts(fromMac, 'other');
		const linuxDefaults = defaultKeyboardShortcuts('other');

		expect(linux.stopResponse).toEqual(linuxDefaults.stopResponse);
		expect(linux.cycleReasoningEffort).toEqual(linuxDefaults.cycleReasoningEffort);
		expect(linux.previousSession).toEqual(linuxDefaults.previousSession);
		expect(linux.toggleMiniWindow).toEqual(linuxDefaults.toggleMiniWindow);
		expect(linux.newChat).toEqual({ command: true, shift: true, key: 'n' });
		expect(linux.nextSession).toEqual({ ctrl: true, meta: false, key: 'Tab' });
	});

	it('leaves macOS settings untouched on macOS', () => {
		const mac = defaultKeyboardShortcuts('mac');
		expect(normalizeKeyboardShortcuts(mac, 'mac')).toEqual(mac);
		expect(normalizeKeyboardShortcuts(undefined, 'mac')).toEqual(mac);
	});

	it('keeps Linux settings stable across reloads', () => {
		const linux = defaultKeyboardShortcuts('other');
		expect(normalizeKeyboardShortcuts(linux, 'other')).toEqual(linux);
	});
});
