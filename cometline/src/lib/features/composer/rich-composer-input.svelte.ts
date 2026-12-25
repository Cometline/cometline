import { tick } from 'svelte';
import {
	resetCustomCaret,
	scheduleCustomCaretMeasure,
	type CustomCaretState
} from '#lib/dom/custom-caret.js';
import { openLink, prefersExternalBrowser } from '#lib/open-link.js';
import { shellStore } from '#lib/stores/shell.svelte.js';
import { openWorkspaceFilePreview } from '#lib/features/workspace/open-file-preview.js';
import { isSelectionAtEditorEdge } from '#lib/features/composer/composer-caret.js';
import {
	makeDirChip,
	makeFileChip,
	makePasteChip,
	personaChipForLabel,
	unmountPersonaChips
} from '#lib/features/composer/rich-composer-chips.js';
import {
	decorateEditor,
	selectionTextWithPasteChips,
	pasteBodies,
	serialize,
	serializePasteDisplay,
	type DecorateOptions
} from '#lib/features/composer/rich-composer-decorate.js';
import {
	restorePastedDisplay,
	storedPastedText,
	type PastedDisplayPart
} from '#lib/features/composer/rich-composer-paste.js';
import {
	findActiveHash,
	findActiveMention,
	replaceRangeWithNodes,
	setCaretPosition
} from '#lib/features/composer/rich-composer-selection.js';

export function createRichComposerInputController(deps: {
	getEditor: () => HTMLDivElement | null;
	setValue: (value: string) => void;
	getSkillNames: () => string[];
	getMentionsEnabled: () => boolean;
	onkeydown: (e: KeyboardEvent) => void;
	onfiles: (files: File[]) => void;
	onmentionquery: (payload: { query: string; active: boolean }) => void;
	onpersonaquery?: (payload: { query: string; active: boolean }) => void;
}) {
	let focused = $state(false);
	let caretReady = $state(false);
	// Guard so our own DOM writes don't recursively re-trigger input handling.
	let syncing = false;
	// IME composition guard — Enter during candidate selection must not trigger send.
	let composing = false;
	let lastMentionActive = $state(false);
	let lastMentionQuery = $state('');
	let lastPersonaActive = $state(false);
	let lastPersonaQuery = $state('');

	function readValue() {
		const editor = deps.getEditor();
		if (!editor) return;
		let next = serialize(editor);
		// Empty contenteditable often has a lone <br>; don't treat that as content.
		if (next === '\n' && !editor.textContent) next = '';
		deps.setValue(next);
	}

	function scheduleCaretMeasure() {
		scheduleCustomCaretMeasure(deps.getEditor());
	}

	function resetCaretTrail() {
		resetCustomCaret(deps.getEditor());
	}

	let queuedCaretState: CustomCaretState | null = null;
	let caretStateUpdateQueued = false;

	function onCaretStateChange(state: CustomCaretState) {
		queuedCaretState = state;
		if (caretStateUpdateQueued) return;
		caretStateUpdateQueued = true;
		queueMicrotask(() => {
			caretStateUpdateQueued = false;
			if (!queuedCaretState) return;
			focused = queuedCaretState.focused;
			caretReady = queuedCaretState.ready;
			queuedCaretState = null;
		});
	}

	function activeMention() {
		return findActiveMention(deps.getEditor(), deps.getMentionsEnabled());
	}

	function updateMentionState() {
		if (!deps.getEditor()) return;
		const mention = activeMention();
		const active = mention !== null;
		const query = mention?.query ?? '';
		if (active !== lastMentionActive || query !== lastMentionQuery) {
			lastMentionActive = active;
			lastMentionQuery = query;
			deps.onmentionquery({ query, active });
		}
		const persona = findActiveHash(deps.getEditor(), true);
		const personaActive = persona !== null && !active;
		const personaQuery = personaActive ? (persona?.query ?? '') : '';
		if (personaActive !== lastPersonaActive || personaQuery !== lastPersonaQuery) {
			lastPersonaActive = personaActive;
			lastPersonaQuery = personaQuery;
			deps.onpersonaquery?.({ query: personaQuery, active: personaActive });
		}
	}

	function decorate(opts?: DecorateOptions) {
		return decorateEditor(deps.getEditor(), deps.getSkillNames(), opts);
	}

	function syncDecorations(opts?: DecorateOptions) {
		syncing = true;
		decorate(opts);
		syncing = false;
		readValue();
		scheduleCaretMeasure();
	}

	function onInput() {
		if (syncing || !deps.getEditor()) return;
		syncDecorations();
		updateMentionState();
	}

	function insertNodesAtCaret(nodes: Node[]) {
		const editor = deps.getEditor();
		if (!editor) return;
		editor.focus({ preventScroll: true });
		const sel = window.getSelection();
		const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
		if (range && editor.contains(range.commonAncestorContainer)) {
			replaceRangeWithNodes(range, nodes);
			return;
		}
		editor.append(...nodes);
		setCaretPosition(editor, true);
	}

	function insertPasteChip(text: string) {
		const chip = makePasteChip(text);
		const space = document.createTextNode('\u00a0');
		syncing = true;
		insertNodesAtCaret([chip, space]);
		syncing = false;
		readValue();
		scheduleCaretMeasure();
		updateMentionState();
	}

	function onPaste(e: ClipboardEvent) {
		const files = Array.from(e.clipboardData?.files ?? []).filter((file) =>
			file.type.startsWith('image/')
		);
		if (files.length > 0) {
			e.preventDefault();
			deps.onfiles(files);
			return;
		}

		// Force plain-text paste so we don't inherit foreign HTML. Large pastes
		// become a chip so the contenteditable never lays out the raw text.
		const text = e.clipboardData?.getData('text/plain');
		if (text == null) return;
		e.preventDefault();
		const collapsed = storedPastedText(text);
		if (collapsed) {
			insertPasteChip(collapsed);
			return;
		}
		document.execCommand('insertText', false, text.replace(/\r\n?/g, '\n'));
		if (!deps.getEditor()) return;
		syncDecorations({ allowCaretEnd: true });
	}

	function writeExpandedClipboard(e: ClipboardEvent): boolean {
		const editor = deps.getEditor();
		if (!editor || !e.clipboardData) return false;
		const text = selectionTextWithPasteChips(editor);
		if (text == null) return false;
		e.preventDefault();
		e.clipboardData.setData('text/plain', text);
		return true;
	}

	function onCopy(e: ClipboardEvent) {
		writeExpandedClipboard(e);
	}

	function onCut(e: ClipboardEvent) {
		if (!writeExpandedClipboard(e)) return;
		const sel = window.getSelection();
		if (!sel || sel.rangeCount === 0) return;
		sel.getRangeAt(0).deleteContents();
		readValue();
		scheduleCaretMeasure();
		updateMentionState();
	}

	function onCompositionStart() {
		composing = true;
	}

	function onCompositionEnd() {
		setTimeout(() => {
			composing = false;
			scheduleCaretMeasure();
		}, 0);
	}

	function onKeydownInternal(e: KeyboardEvent) {
		if ((composing || e.isComposing) && !e.ctrlKey && !e.metaKey && !e.altKey) return;
		deps.onkeydown(e);
	}

	function onEditorClick(e: MouseEvent) {
		const target = e.target;
		if (!(target instanceof Element)) return;
		const chip = target.closest('.rce-chip');
		if (!(chip instanceof HTMLElement)) return;
		if (chip.dataset.pastedText != null || chip.dataset.personaName) {
			e.preventDefault();
			return;
		}
		if (chip.dataset.filePath) {
			e.preventDefault();
			const path = chip.dataset.filePath;
			if (chip.classList.contains('rce-dir-chip') || path.endsWith('/')) {
				shellStore.openWorkspacePanelBrowse();
				return;
			}
			openWorkspaceFilePreview(path);
			return;
		}
		if (chip.dataset.url) {
			e.preventDefault();
			openLink(chip.dataset.url, { external: prefersExternalBrowser(e) });
		}
	}

	function focus(options?: { position?: 'start' | 'end' }) {
		const editor = deps.getEditor();
		editor?.focus({ preventScroll: true });
		if (!editor) return;
		const atEnd =
			options?.position === 'end' ||
			(options?.position !== 'start' && Boolean(editor.textContent?.length));
		setCaretPosition(editor, atEnd);
		scheduleCaretMeasure();
	}

	async function focusAsync(options?: { position?: 'start' | 'end' }) {
		await tick();
		focus(options);
	}

	function insertText(text: string) {
		if (!deps.getEditor()) return;
		focus();
		document.execCommand('insertText', false, text);
		readValue();
		scheduleCaretMeasure();
	}

	function insertPersonaTag(name: string) {
		const editor = deps.getEditor();
		if (!editor) return;
		const hash = findActiveHash(editor, true);
		const chip = personaChipForLabel(name);
		const nodes = chip
			? [chip, document.createTextNode(' ')]
			: [document.createTextNode(`#${name} `)];
		syncing = true;
		if (hash) {
			replaceRangeWithNodes(hash.range, nodes);
		} else {
			insertNodesAtCaret(nodes);
		}
		syncing = false;
		readValue();
		scheduleCaretMeasure();
		updateMentionState();
	}

	function insertFileMention(path: string) {
		const editor = deps.getEditor();
		if (!editor) return;
		const mention = activeMention();
		const chip = path.endsWith('/') ? makeDirChip(path) : makeFileChip(path);
		const space = document.createTextNode('\u00a0');
		syncing = true;
		if (mention) {
			replaceRangeWithNodes(mention.range, [chip, space]);
		} else {
			editor.focus({ preventScroll: true });
			const sel = window.getSelection();
			const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
			if (range && editor.contains(range.commonAncestorContainer)) {
				replaceRangeWithNodes(range, [chip, space]);
			} else {
				editor.append(chip, space);
				const endRange = document.createRange();
				endRange.selectNodeContents(editor);
				endRange.collapse(false);
				sel?.removeAllRanges();
				sel?.addRange(endRange);
			}
		}
		decorate();
		syncing = false;
		readValue();
		scheduleCaretMeasure();
		updateMentionState();
	}

	function expandedRecallText(parts: PastedDisplayPart[]): string {
		return parts
			.map((part) => (part.kind === 'paste' ? (part.text ?? `[${part.label}]`) : part.text))
			.join('');
	}

	function getPasteBodies(): string[] {
		const editor = deps.getEditor();
		if (!editor) return [];
		return pasteBodies(editor);
	}

	function getPasteDisplayText(): string | undefined {
		const editor = deps.getEditor();
		if (!editor) return undefined;
		const display = serializePasteDisplay(editor)?.trim();
		return display || undefined;
	}

	function getFilePaths(): string[] {
		const editor = deps.getEditor();
		if (!editor) return [];
		const chips = editor.querySelectorAll('.rce-file-chip, .rce-dir-chip');
		const paths: string[] = [];
		for (const chip of chips) {
			const path = (chip as HTMLElement).dataset.filePath;
			if (path) paths.push(path);
		}
		return paths;
	}

	function setText(text: string, pastes?: readonly string[], display?: string) {
		const editor = deps.getEditor();
		if (!editor) {
			deps.setValue(text);
			return;
		}
		unmountPersonaChips(editor);
		const restored = pastes?.length ? restorePastedDisplay(display ?? text, pastes) : null;
		if (restored) {
			syncing = true;
			const fragment = document.createDocumentFragment();
			for (const part of restored) {
				if (part.kind === 'paste' && part.text) {
					fragment.append(makePasteChip(part.text));
				} else if (part.kind === 'paste') {
					fragment.append(document.createTextNode(`[${part.label}]`));
				} else if (part.text) {
					fragment.append(document.createTextNode(part.text));
				}
			}
			fragment.append(document.createTextNode('\u00a0'));
			editor.replaceChildren(fragment);
			syncing = false;
			deps.setValue(expandedRecallText(restored));
			syncDecorations({ allowCaretEnd: true });
			focus({ position: 'end' });
			return;
		}
		// History recall and draft restore go through setText. Keep collapsed
		// pastes as a chip so the editor never lays the body out.
		if (storedPastedText(text)) {
			syncing = true;
			editor.replaceChildren(makePasteChip(text), document.createTextNode('\u00a0'));
			syncing = false;
			deps.setValue(text);
			focus({ position: 'end' });
			return;
		}
		editor.textContent = text;
		deps.setValue(text);
		focus({ position: 'end' });
		syncDecorations({ allowCaretEnd: true });
	}

	function clear() {
		const editor = deps.getEditor();
		if (editor) {
			unmountPersonaChips(editor);
			editor.innerHTML = '';
		}
		deps.setValue('');
		resetCaretTrail();
		if (focused && editor) {
			editor.focus({ preventScroll: true });
			setCaretPosition(editor, false);
			scheduleCaretMeasure();
		}
	}

	function isCaretAtStart(): boolean {
		return isSelectionAtEditorEdge(deps.getEditor(), 'start');
	}

	function isCaretAtEnd(): boolean {
		return isSelectionAtEditorEdge(deps.getEditor(), 'end');
	}

	return {
		get focused() {
			return focused;
		},
		get caretReady() {
			return caretReady;
		},
		onCaretStateChange,
		updateMentionState,
		syncDecorations,
		onInput,
		onPaste,
		onCopy,
		onCut,
		onCompositionStart,
		onCompositionEnd,
		onKeydownInternal,
		onEditorClick,
		focus,
		focusAsync,
		insertText,
		insertFileMention,
		insertPersonaTag,
		getFilePaths,
		getPasteBodies,
		getPasteDisplayText,
		setText,
		clear,
		isCaretAtStart,
		isCaretAtEnd
	};
}
