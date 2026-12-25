// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { findActiveHash, findActiveMention } from './rich-composer-selection';

function editorWith(text: string, caret: number) {
	const editor = document.createElement('div');
	editor.contentEditable = 'true';
	editor.textContent = text;
	document.body.append(editor);
	const node = editor.firstChild!;
	const range = document.createRange();
	range.setStart(node, caret);
	range.collapse(true);
	const sel = window.getSelection();
	sel?.removeAllRanges();
	sel?.addRange(range);
	return {
		editor,
		cleanup: () => editor.remove()
	};
}

describe('composer hash and mention triggers', () => {
	it('opens a hash query at a word boundary', () => {
		const mounted = editorWith('#Sou', 4);
		expect(findActiveHash(mounted.editor, true)?.query).toBe('Sou');
		expect(findActiveMention(mounted.editor, true)).toBeNull();
		mounted.cleanup();
	});

	it('keeps at-mentions for files', () => {
		const mounted = editorWith('@src', 4);
		expect(findActiveMention(mounted.editor, true)?.query).toBe('src');
		expect(findActiveHash(mounted.editor, true)).toBeNull();
		mounted.cleanup();
	});
});
