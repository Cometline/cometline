// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';

const runtime = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('#lib/client/settings.js', async (original) => ({
	...(await original<object>()),
	getRuntimeSettings: runtime.get
}));

import Page from './+page.svelte';

describe('settings route', () => {
	it('waits for runtime settings before showing the panel', async () => {
		runtime.get.mockRejectedValueOnce(new Error('down'));
		runtime.get.mockResolvedValue({ settings: {}, revision: 'r1' });
		render(Page);
		expect(await screen.findByText('Settings are unavailable')).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
		expect(
			await screen.findByRole('button', { name: 'Save changes' }, { timeout: 5000 })
		).toBeTruthy();
	});
});
