import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyRuntimePlatformAttribute, currentRuntimePlatform } from './platform';

describe('currentRuntimePlatform', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('defaults to mac outside Electron (tests, Storybook, browsers)', () => {
		expect(currentRuntimePlatform()).toBe('mac');
	});

	it('reports other for an Electron renderer on Linux', () => {
		vi.stubGlobal('navigator', {
			userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Cometline/0.1.0 Chrome/148 Electron/42.4.0',
			platform: 'Linux x86_64'
		});
		expect(currentRuntimePlatform()).toBe('other');
		const doc = { documentElement: { dataset: {} as DOMStringMap } } as Document;
		applyRuntimePlatformAttribute(doc);
		expect(doc.documentElement.dataset.platform).toBe('other');
	});

	it('reports mac for an Electron renderer on macOS', () => {
		vi.stubGlobal('navigator', {
			userAgent: 'Mozilla/5.0 (Macintosh) Cometline/0.1.0 Electron/42.4.0',
			platform: 'MacIntel'
		});
		expect(currentRuntimePlatform()).toBe('mac');
	});
});
