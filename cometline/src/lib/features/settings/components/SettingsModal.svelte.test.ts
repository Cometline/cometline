// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsModal from './SettingsModal.svelte';

const store = vi.hoisted(() => ({
	runtimeLoaded: false,
	refreshRuntime: vi.fn(),
	refreshPersonas: vi.fn(),
	settingsOpen: true,
	closeSettings: vi.fn()
}));
vi.mock('#lib/stores/settings.svelte.js', () => ({ settingsStore: store }));
vi.mock('#lib/stores/shell.svelte.js', () => ({ shellStore: store }));
vi.mock('#lib/features/settings/components/SettingsPanel.svelte', () => ({
	default: () => {}
}));

beforeEach(() => {
	vi.resetAllMocks();
	store.runtimeLoaded = false;
	HTMLDialogElement.prototype.showModal = function () {
		this.open = true;
	};
	HTMLDialogElement.prototype.close = function () {
		this.open = false;
	};
});

describe('SettingsModal', () => {
	it('explains that settings need CometMind and offers a retry', async () => {
		store.refreshRuntime.mockRejectedValue(new Error('offline'));
		render(SettingsModal);
		expect(screen.getByText('Settings are unavailable')).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
		expect(store.refreshRuntime).toHaveBeenCalled();
		await waitFor(() => expect(screen.getByRole('button', { name: /Try again/ })).toBeTruthy());
		await fireEvent.click(screen.getByRole('button', { name: /Cancel/ }));
		expect(store.closeSettings).toHaveBeenCalled();
	});

	it('shows no message once CometMind has answered', () => {
		store.runtimeLoaded = true;
		render(SettingsModal);
		expect(screen.queryByText('Settings are unavailable')).toBeNull();
	});
});
