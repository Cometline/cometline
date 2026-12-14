// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/svelte';
import Harness from './SettingsCometMindPanel.mcp.harness.svelte';

vi.mock('#lib/client/cometmind.js', () => ({
	listMcpServers: () => Promise.resolve([]),
	listMcpTools: () => Promise.resolve([]),
	reconnectMcpServer: vi.fn(),
	startMcpOAuth: vi.fn(),
	testMcpServer: vi.fn(),
	getCstackPack: () =>
		Promise.resolve({
			installed_version: '5',
			remote_version: '',
			update_available: false,
			source: 'bundled',
			bundled_version: '5',
			bundled_commit: 'f42e08cf8c673a1c775e8a5b7b2cf55b7fe433b4',
			bundled_date: '2026-12-12T03:18:50+08:00',
			last_fetch_at: '2026-12-14T02:00:00Z',
			last_fetch_error: 'dial tcp: connection refused',
			kept_edits: ['playbooks/bug-fix.md'],
			last_install_error: 'permission denied'
		}),
	updateCstackPack: vi.fn()
}));

vi.mock('#lib/stores/shell.svelte.js', () => ({
	shellStore: { workspacePath: '/tmp/workspace' }
}));

describe('SettingsConnectorPanel cstack row', () => {
	it('says the bundled copy is in use when the update check failed', async () => {
		const { container } = render(Harness);

		await waitFor(() => {
			const text = container.querySelector('.cstack-card')?.textContent ?? '';
			expect(text).toContain('Version 5, the copy shipped with the app (2026-12-12).');
			expect(text).toContain('The last update check failed.');
			expect(text).toContain('Kept your edits in 1 file.');
			const kept = [...container.querySelectorAll('.cstack-kept li')].map(
				(li) => li.textContent
			);
			expect(kept).toEqual(['playbooks/bug-fix.md']);
			expect(text).toContain('The copy shipped with the app could not be installed.');
		});
	});
});
