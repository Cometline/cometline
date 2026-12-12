import { describe, expect, it, vi } from 'vitest';
import { isHttpUrl, normalizeUserUrl } from './http-url';
import { openLink, prefersExternalBrowser } from './open-link';

describe('http-url', () => {
	it('accepts http and https URLs', () => {
		expect(isHttpUrl('https://example.com')).toBe(true);
		expect(isHttpUrl('http://localhost:5173')).toBe(true);
		expect(isHttpUrl('mailto:test@example.com')).toBe(false);
	});

	it('normalizes user-typed URLs with https prefix', () => {
		expect(normalizeUserUrl('youtube.com/watch?v=abc')).toBe('https://youtube.com/watch?v=abc');
		expect(normalizeUserUrl('https://example.com/path')).toBe('https://example.com/path');
		expect(normalizeUserUrl('localhost:5173')).toBe('https://localhost:5173/');
	});

	it('treats bare words and invalid hosts as search queries', () => {
		expect(normalizeUserUrl('facebook')).toBe('https://www.google.com/search?q=facebook');
		expect(normalizeUserUrl('not a url!!!')).toBe(
			'https://www.google.com/search?q=not%20a%20url!!!'
		);
	});

	it('rejects empty input', () => {
		expect(normalizeUserUrl('')).toBeNull();
		expect(normalizeUserUrl('   ')).toBeNull();
	});
});

const { openWorkspacePanelUrlForActive } = vi.hoisted(() => ({
	openWorkspacePanelUrlForActive: vi.fn()
}));

vi.mock('#lib/stores/shell.svelte.js', () => ({
	shellStore: { openWorkspacePanelUrlForActive }
}));

describe('openLink', () => {
	it('treats Cmd and Ctrl as the external-browser modifier', () => {
		expect(prefersExternalBrowser({ metaKey: true, ctrlKey: false })).toBe(true);
		expect(prefersExternalBrowser({ metaKey: false, ctrlKey: true })).toBe(true);
		expect(prefersExternalBrowser({ metaKey: false, ctrlKey: false })).toBe(false);
	});

	it('opens http links in the workspace panel unless the click asks for the browser', () => {
		const openExternal = vi.fn();
		vi.stubGlobal('window', {
			electronAPI: { setWorkspacePanelOpen: vi.fn(), openExternal }
		});
		openWorkspacePanelUrlForActive.mockClear();

		openLink('https://example.com');
		expect(openWorkspacePanelUrlForActive).toHaveBeenCalledWith('https://example.com');
		expect(openExternal).not.toHaveBeenCalled();

		openWorkspacePanelUrlForActive.mockClear();
		openLink('https://example.com', { external: true });
		expect(openWorkspacePanelUrlForActive).not.toHaveBeenCalled();
		expect(openExternal).toHaveBeenCalledWith('https://example.com');
	});
});
