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
	it('keeps the historical macOS defaults', () => {
		const mac = defaultKeyboardShortcuts('mac');
		expect(mac.cycleReasoningEffort).toEqual({ ctrl: true, meta: false, key: 't' });
		expect(mac.stopResponse).toEqual({ ctrl: true, meta: false, key: 'c' });
		expect(mac.previousSession).toEqual({ ctrl: true, meta: true, key: 'ArrowUp' });
	});

	it('uses non-colliding defaults on Linux/Windows where Cmd maps to Ctrl', () => {
		const other = defaultKeyboardShortcuts('other');
		const ctrlT = keyEvent({ key: 't', code: 'KeyT', ctrlKey: true });
		const ctrlC = keyEvent({ key: 'c', code: 'KeyC', ctrlKey: true });

		expect(matchesShortcut(ctrlT, other.newChat)).toBe(true);
		expect(matchesShortcut(ctrlT, other.cycleReasoningEffort)).toBe(false);
		expect(matchesShortcut(ctrlC, other.stopResponse)).toBe(false);
		expect(
			matchesShortcut(
				keyEvent({ key: 'E', code: 'KeyE', ctrlKey: true, shiftKey: true }),
				other.cycleReasoningEffort
			)
		).toBe(true);
		expect(other.previousSession).toEqual({ ctrl: true, meta: false, key: 'PageUp' });
		expect(other.nextSession).toEqual({ ctrl: true, meta: false, key: 'PageDown' });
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
			ctrlKey: false,
			metaKey: false,
			altKey: false,
			shiftKey: false,
			target: inTerminal,
			...init
		}) as unknown as KeyboardEvent;

	it('lets plain Ctrl chords reach a focused terminal off macOS', () => {
		expect(isTerminalPassthroughKey(key({ ctrlKey: true }), 'other')).toBe(true);
	});

	it('keeps Shift/Alt chords, non-terminal targets, and macOS on the app', () => {
		expect(isTerminalPassthroughKey(key({ ctrlKey: true, shiftKey: true }), 'other')).toBe(
			false
		);
		expect(isTerminalPassthroughKey(key({ ctrlKey: true, altKey: true }), 'other')).toBe(false);
		expect(
			isTerminalPassthroughKey(key({ ctrlKey: true, target: outside } as never), 'other')
		).toBe(false);
		expect(isTerminalPassthroughKey(key({ ctrlKey: true }), 'mac')).toBe(false);
	});
});

describe('non-mac shortcut table has no collisions', () => {
	it('resolves to unique chords and avoids reserved Linux/terminal keys', () => {
		const other = defaultKeyboardShortcuts('other');
		const chord = (b: NonNullable<(typeof other)[keyof typeof other]>) => {
			const ctrl = Boolean(b.command || b.ctrl);
			return `${ctrl ? 'C' : ''}${b.meta ? 'M' : ''}${b.alt ? 'A' : ''}${b.shift ? 'S' : ''}+${b.key.toLowerCase()}`;
		};
		const chords = Object.values(other).map((b) => chord(b!));
		expect(new Set(chords).size).toBe(chords.length);
		for (const reserved of ['C+c', 'C+v', 'C+x', 'C+w', 'C+q', 'C+a', 'C+z', 'CS+z', 'C+r']) {
			expect(chords).not.toContain(reserved);
		}
		expect(Object.values(other).some((b) => b?.meta)).toBe(false);
	});
});
