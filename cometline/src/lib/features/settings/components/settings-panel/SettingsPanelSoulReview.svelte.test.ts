// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';

import type { SoulReview } from '#lib/client/personas.js';
import { notifyPersonasChanged } from '#lib/personas/changes.js';
import { soulProposalPending } from '../../soul-reviews.svelte.js';
import SettingsPanelSoulReview from './SettingsPanelSoulReview.svelte';

const api = vi.hoisted(() => ({
	listSoulReviews: vi.fn(),
	approveSoulProposal: vi.fn(),
	rejectSoulProposal: vi.fn(),
	restoreSoulHistory: vi.fn()
}));
vi.mock('#lib/client/personas.js', () => api);

function review(personaId: string, personaName: string): SoulReview {
	return {
		personaId,
		personaName,
		proposal: {
			reason: `Clearer rules for ${personaName}`,
			proposedAt: 1,
			currentContent: 'before',
			proposedContent: 'after',
			stale: false,
			oversized: false
		},
		history: []
	};
}

afterEach(() => vi.resetAllMocks());

describe('SettingsPanelSoulReview', () => {
	it('reviews proposals from any persona', async () => {
		const approveSoulProposal = api.approveSoulProposal.mockResolvedValue(undefined);
		const rejectSoulProposal = api.rejectSoulProposal.mockRejectedValue(
			new Error('History entry not found.')
		);
		api.listSoulReviews.mockResolvedValue([review('orb', 'Orb'), review('kitty', 'Kitty')]);
		render(SettingsPanelSoulReview);
		expect(await screen.findByText('Kitty SOUL proposal')).toBeTruthy();
		expect(screen.getByText('Orb SOUL proposal')).toBeTruthy();
		expect(screen.getByText('Clearer rules for Kitty')).toBeTruthy();
		expect(soulProposalPending()).toBe(true);
		await fireEvent.click(screen.getAllByRole('button', { name: 'Approve' })[1]);
		expect(approveSoulProposal).toHaveBeenCalledWith('kitty');
		await waitFor(() =>
			expect(screen.getAllByRole('button', { name: 'Reject' })[0]).toBeEnabled()
		);
		await fireEvent.click(screen.getAllByRole('button', { name: 'Reject' })[0]);
		expect(rejectSoulProposal).toHaveBeenCalledWith('orb');
	});

	it('restores history for its persona and shows failures', async () => {
		const restoreSoulHistory = api.restoreSoulHistory.mockRejectedValue(
			new Error('History entry not found.')
		);
		api.listSoulReviews.mockResolvedValue([
			{
				...review('kitty', 'Kitty'),
				proposal: null,
				history: [{ id: 'old', createdAt: 1 }]
			}
		]);
		render(SettingsPanelSoulReview);
		expect(await screen.findByText('Kitty SOUL history')).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
		expect(restoreSoulHistory).toHaveBeenCalledWith('kitty', 'old');
		expect(await screen.findByRole('alert')).toHaveTextContent('History entry not found.');
	});

	it('reloads proposals when the window gains focus or personas change', async () => {
		const listSoulReviews = api.listSoulReviews
			.mockResolvedValueOnce([])
			.mockResolvedValueOnce([review('orb', 'Orb')]);
		render(SettingsPanelSoulReview);
		await waitFor(() => expect(listSoulReviews).toHaveBeenCalledTimes(1));
		window.dispatchEvent(new Event('focus'));
		expect(await screen.findByRole('button', { name: 'Approve' })).toBeTruthy();
		expect(listSoulReviews).toHaveBeenCalledTimes(2);
		listSoulReviews.mockResolvedValueOnce([]);
		notifyPersonasChanged();
		await waitFor(() => expect(soulProposalPending()).toBe(false));
	});
});
