// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { defaultKeyboardShortcuts } from '#lib/keyboard-shortcuts.js';
import { shellStore } from '#lib/stores/shell.svelte.js';
import { matchesStopShortcut } from './stop-shortcut';

const stop = defaultKeyboardShortcuts('other').stopResponse;

function escapeOn(target: Element | Document, init: KeyboardEventInit = {}) {
	let seen: KeyboardEvent | undefined;
	const listener = (e: Event) => (seen = e as KeyboardEvent);
	document.addEventListener('keydown', listener);
	target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, ...init }));
	document.removeEventListener('keydown', listener);
	return seen!;
}

describe('matchesStopShortcut (Escape)', () => {
	afterEach(() => {
		document.body.innerHTML = '';
		shellStore.closeSettings();
	});

	it('stops the response from the page or the composer', () => {
		document.body.innerHTML = '<div class="rce-editor" contenteditable="true"></div>';
		expect(matchesStopShortcut(escapeOn(document.body), stop)).toBe(true);
		expect(matchesStopShortcut(escapeOn(document.querySelector('.rce-editor')!), stop)).toBe(
			true
		);
	});

	it('yields to dialogs, menus, and listboxes', () => {
		for (const markup of [
			'<dialog open></dialog>',
			'<div role="dialog"></div>',
			'<div role="menu"></div>',
			'<div role="listbox"></div>'
		]) {
			document.body.innerHTML = markup;
			expect(matchesStopShortcut(escapeOn(document.body), stop)).toBe(false);
		}
	});

	it('yields to the settings page', () => {
		shellStore.openSettings();
		expect(matchesStopShortcut(escapeOn(document.body), stop)).toBe(false);
	});

	it('yields to the terminal, code editor, and other text fields', () => {
		document.body.innerHTML =
			'<div class="xterm"><textarea id="t"></textarea></div><div class="cm-editor"><div id="c"></div></div><input id="i" />';
		for (const id of ['t', 'c', 'i']) {
			expect(matchesStopShortcut(escapeOn(document.getElementById(id)!), stop)).toBe(false);
		}
	});

	it('yields to Escape that something already handled or an IME is using', () => {
		const handled = new KeyboardEvent('keydown', {
			key: 'Escape',
			cancelable: true
		});
		handled.preventDefault();
		expect(matchesStopShortcut(handled, stop)).toBe(false);
		expect(matchesStopShortcut(escapeOn(document.body, { isComposing: true }), stop)).toBe(
			false
		);
	});

	it('leaves non-Escape stop bindings (macOS Ctrl+C) untouched by overlays', () => {
		document.body.innerHTML = '<div role="dialog"></div>';
		const ctrlC = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true });
		expect(matchesStopShortcut(ctrlC, defaultKeyboardShortcuts('mac').stopResponse)).toBe(true);
	});
});
