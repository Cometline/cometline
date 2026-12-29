import { describe, expect, it } from 'vitest';
import { workspacePathReady } from './workspace-paths.svelte';

describe('workspacePathReady', () => {
	it('treats the placeholder root as not ready', () => {
		expect(workspacePathReady('/')).toBe(false);
		expect(workspacePathReady('')).toBe(false);
		expect(workspacePathReady('/Users/me/cometline')).toBe(true);
	});
});
