import { expect, it, vi } from 'vitest';
import type { CometMindMCPSettings, MCPServerConfig } from '#lib/cometmind-settings.js';

const preview = vi.hoisted(() => vi.fn());
vi.mock('#lib/client/settings.js', async (original) => ({
	...(await original<object>()),
	previewCursorMcpImport: preview
}));

import { settingsStore } from '#lib/stores/settings.svelte.js';
import { createMcpPanelController } from './mcp-panel-controller.svelte';
import { defaultSettings, normalizeSettings } from './schema';
import { runtimePatch } from './settings-patch';

it('reimports a server deleted in the same draft under a new id', async () => {
	const saved: MCPServerConfig = {
		id: 'fs',
		name: 'fs',
		enabled: true,
		transport: 'stdio',
		command: 'npx',
		env: { TOKEN: '__REDACTED__' }
	};
	const settings = defaultSettings();
	settings.cometmind.mcp = { enabled: true, servers: [saved] };
	settingsStore.apply(settings);
	const base = normalizeSettings(settings);

	let mcp: CometMindMCPSettings = base.cometmind.mcp;
	const controller = createMcpPanelController({
		getMcp: () => mcp,
		setMcp: (next) => (mcp = next),
		getOnPersistBeforeRuntimeAction: () => undefined
	});
	preview.mockResolvedValue([{ ...saved, id: 'fs-2', importToken: 'cursor:ZnM' }]);
	controller.removeServer('fs');
	await controller.importFromCursor();
	expect(preview).toHaveBeenCalledWith(['fs']);

	controller.updateServer('fs-2', { name: 'Renamed' });
	const next = normalizeSettings({ ...base, cometmind: { ...base.cometmind, mcp } });
	expect(runtimePatch(base, next)).toMatchObject({
		cometmind: {
			mcp: {
				servers: {
					fs: null,
					'fs-2': { name: 'Renamed', importToken: 'cursor:ZnM', env: saved.env }
				}
			}
		}
	});
});
