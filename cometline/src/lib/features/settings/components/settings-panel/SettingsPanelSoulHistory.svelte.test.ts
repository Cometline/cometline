// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';

import type { SoulHistory } from '#lib/client/personas.js';
import { notifyPersonasChanged } from '#lib/personas/changes.js';
import SettingsPanelSoulHistory from './SettingsPanelSoulHistory.svelte';

const api = vi.hoisted(() => ({
	listSoulHistories: vi.fn(),
	restoreSoulHistory: vi.fn()
}));
vi.mock('#lib/client/personas.js', () => api);

function history(personaId: string, personaName: string, proposed = false): SoulHistory {
	return { personaId, personaName, history: [{ id: 'old', createdAt: 1, proposed }] };
}

afterEach(() => vi.resetAllMocks());

describe('SettingsPanelSoulHistory', () => {
	it('restores history for its persona and shows failures', async () => {
		const restoreSoulHistory = api.restoreSoulHistory.mockRejectedValue(
			new Error('History entry not found.')
		);
		api.listSoulHistories.mockResolvedValue([history('kitty', 'Kitty')]);
		render(SettingsPanelSoulHistory);
		expect(await screen.findByText('Kitty SOUL history')).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
		expect(restoreSoulHistory).toHaveBeenCalledWith('kitty', 'old');
		expect(await screen.findByRole('alert')).toHaveTextContent('History entry not found.');
	});

	it('marks proposals left from the retired review flow', async () => {
		api.listSoulHistories.mockResolvedValue([history('orb', 'Orb', true)]);
		render(SettingsPanelSoulHistory);
		expect(await screen.findByText(/unapproved proposal/)).toBeTruthy();
	});

	it('reloads history when the window gains focus or personas change', async () => {
		const listSoulHistories = api.listSoulHistories
			.mockResolvedValueOnce([])
			.mockResolvedValueOnce([history('orb', 'Orb')]);
		render(SettingsPanelSoulHistory);
		await waitFor(() => expect(listSoulHistories).toHaveBeenCalledTimes(1));
		window.dispatchEvent(new Event('focus'));
		expect(await screen.findByRole('button', { name: 'Restore' })).toBeTruthy();
		expect(listSoulHistories).toHaveBeenCalledTimes(2);
		listSoulHistories.mockResolvedValueOnce([]);
		notifyPersonasChanged();
		await waitFor(() => expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull());
	});
});
