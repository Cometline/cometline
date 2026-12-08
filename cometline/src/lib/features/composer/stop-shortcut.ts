import { matchesShortcut, type ShortcutBinding } from '#lib/keyboard-shortcuts.js';
import { inboxStore } from '#lib/stores/inbox.svelte.js';
import { shellStore } from '#lib/stores/shell.svelte.js';

const OVERLAY_SELECTOR =
	'dialog[open], [role="dialog"], [aria-modal="true"], [role="menu"], [role="listbox"]';

/**
 * Escape also closes dialogs, menus, settings, the inbox, find bars, and it is
 * a key the terminal and code editor need. Those win over "stop response".
 */
function escapeBelongsToOtherUI(event: KeyboardEvent): boolean {
	if (event.isComposing || event.defaultPrevented) return true;
	if (shellStore.settingsOpen || inboxStore.drawerOpen) return true;
	const target = event.target instanceof Element ? event.target : null;
	if (target?.closest('.xterm, .cm-editor')) return true;
	const editable = target?.closest('input, textarea, select, [contenteditable="true"]');
	if (editable && !editable.closest('.rce-editor')) return true;
	return document.querySelector(OVERLAY_SELECTOR) !== null;
}

/** Whether `event` is the stop-response shortcut and nothing else claims it. */
export function matchesStopShortcut(
	event: KeyboardEvent,
	binding: ShortcutBinding | undefined
): boolean {
	if (!matchesShortcut(event, binding)) return false;
	return event.key !== 'Escape' || !escapeBelongsToOtherUI(event);
}
