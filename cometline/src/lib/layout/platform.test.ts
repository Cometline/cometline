import { describe, expect, it } from 'vitest';
import { isMacPlatform } from './platform.js';

describe('isMacPlatform', () => {
	it('detects macOS navigator platforms', () => {
		expect(isMacPlatform('MacIntel')).toBe(true);
		expect(isMacPlatform('MacARM')).toBe(true);
	});

	it('treats Windows and Linux as non-mac', () => {
		expect(isMacPlatform('Win32')).toBe(false);
		expect(isMacPlatform('Linux x86_64')).toBe(false);
		expect(isMacPlatform('Linux aarch64')).toBe(false);
	});
});
