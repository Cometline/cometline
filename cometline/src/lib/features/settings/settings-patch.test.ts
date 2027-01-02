import { describe, expect, it } from 'vitest';
import type { ProviderSettings } from '#lib/types.js';
import { defaultSettings, newProvider, normalizeSettings } from './schema';
import { desktopPatch, runtimePatch } from './settings-patch';

function edit(base: ProviderSettings, change: (s: ProviderSettings) => void) {
	const next = structuredClone(base);
	change(next);
	return next;
}

describe('runtimePatch', () => {
	const base = normalizeSettings(defaultSettings());
	const id = base.providers[0]!.id;

	it('is empty for an unchanged document and ignores client preferences', () => {
		expect(
			runtimePatch(
				base,
				edit(base, (s) => (s.app.hasSeenIntro = true))
			)
		).toEqual({});
	});

	it('patches providers one field at a time', () => {
		const added = newProvider('extra');
		const next = edit(base, (s) => {
			s.providers[0]!.enabled = true;
			s.providers.splice(1, 1);
			s.providers.push(added);
		});
		expect(runtimePatch(base, next)).toEqual({
			providers: { [id]: { enabled: true }, [base.providers[1]!.id]: null, extra: added }
		});
	});

	it('sends a reimported MCP server whole', () => {
		const server = { id: 'fs', name: 'fs', enabled: true, transport: 'stdio' as const };
		const before = edit(base, (s) => (s.cometmind.mcp.servers = [server]));
		const again = { ...server, importToken: 'cursor:ZnM' };
		const after = edit(base, (s) => (s.cometmind.mcp.servers = [again]));
		expect(runtimePatch(before, after)).toEqual({
			cometmind: { mcp: { servers: { fs: again } } }
		});
	});

	it('removes dropped fields with null', () => {
		const before = edit(base, (s) => (s.providers[0]!.manualModels = ['m']));
		expect(runtimePatch(before, base)).toEqual({ providers: { [id]: { manualModels: null } } });
	});

	it('sends the whole list when the order changes', () => {
		const next = edit(base, (s) => s.providers.reverse());
		expect(runtimePatch(base, next)).toEqual({ providers: next.providers });
	});
});

describe('desktopPatch', () => {
	it('carries only the client preferences a draft owns', () => {
		const base = defaultSettings();
		const next = edit(base, (s) => {
			s.app.personaId = 'other';
			s.app.miniWindowInactivityTimeoutMinutes = 99;
			s.cometmind.logLevel = 'debug';
		});
		expect(desktopPatch(base, next)).toEqual({
			app: { miniWindowInactivityTimeoutMinutes: 99 }
		});
	});
});
