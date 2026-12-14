// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/svelte';
import { flushSync } from 'svelte';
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
			bundled_commit: 'f42e08c',
			bundled_date: '2026-12-12T03:18:50+08:00',
			last_fetch_at: '',
			last_fetch_error: '',
			kept_edits: [],
			last_install_error: ''
		}),
	updateCstackPack: vi.fn()
}));

vi.mock('#lib/stores/shell.svelte.js', () => ({
	shellStore: { workspacePath: '/tmp/workspace' }
}));

afterEach(() => {
	vi.clearAllMocks();
});

describe('SettingsCometMindPanel MCP add server', () => {
	it('keeps the parent draft in sync when toggling MCP tools', async () => {
		const { container } = render(Harness);

		await waitFor(() => {
			expect(container.querySelector('[data-testid="mcp-enabled"]')?.textContent).toBe(
				'false'
			);
		});

		const toggle = [...container.querySelectorAll('button[role="switch"]')].find((button) =>
			button.getAttribute('aria-label')?.includes('Use MCP tools')
		) as HTMLButtonElement | undefined;
		expect(toggle).toBeTruthy();
		await fireEvent.click(toggle!);

		await waitFor(() => {
			expect(container.querySelector('[data-testid="mcp-enabled"]')?.textContent).toBe(
				'true'
			);
		});
	});

	it('shows the new server in the MCP list after Add server', async () => {
		const { container } = render(Harness);

		await waitFor(() => {
			expect(container.textContent).toContain('Custom connectors');
		});

		const addButton = [...container.querySelectorAll('button')].find((button) =>
			button.textContent?.includes('Add server')
		);
		expect(addButton).toBeTruthy();

		flushSync(() => {
			addButton!.click();
		});

		await waitFor(() => {
			expect(container.querySelector('[data-testid="server-count"]')?.textContent).toBe('1');
			expect(container.textContent).toContain('MCP Server 1');
		});
	});
});
