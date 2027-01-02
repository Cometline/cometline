// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';

import type { SoulReview } from '#lib/electron-api.js';
import { soulProposalPending } from '../../soul-reviews.svelte.js';
import SettingsPanelSoulReview from './SettingsPanelSoulReview.svelte';

function review(personaId: string, personaName: string): SoulReview {
	return {
		personaId,
		personaName,
		proposal: {
			meta: { reason: `Clearer rules for ${personaName}`, proposed_at: 1, base_hash: 'abc' },
			currentContent: 'before',
			proposedContent: 'after',
			stale: false,
			oversized: false
		},
		history: []
	};
}

afterEach(() => vi.unstubAllGlobals());

describe('SettingsPanelSoulReview', () => {
	it('reviews proposals from any persona', async () => {
		const approveSoulProposal = vi.fn().mockResolvedValue({ ok: true });
		const rejectSoulProposal = vi.fn().mockResolvedValue({ ok: true });
		vi.stubGlobal('electronAPI', {
			listSoulReviews: vi
				.fn()
				.mockResolvedValue([review('orb', 'Orb'), review('kitty', 'Kitty')]),
			approveSoulProposal,
			rejectSoulProposal
		});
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
		const restoreSoulHistory = vi
			.fn()
			.mockResolvedValue({ ok: false, error: 'History entry not found.' });
		vi.stubGlobal('electronAPI', {
			listSoulReviews: vi.fn().mockResolvedValue([
				{
					...review('kitty', 'Kitty'),
					proposal: null,
					history: [{ id: 'old', createdAt: 1 }]
				}
			]),
			restoreSoulHistory
		});
		render(SettingsPanelSoulReview);
		expect(await screen.findByText('Kitty SOUL history')).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
		expect(restoreSoulHistory).toHaveBeenCalledWith('kitty', 'old');
		expect(await screen.findByRole('alert')).toHaveTextContent('History entry not found.');
	});

	it('reloads proposals when the window gains focus', async () => {
		const listSoulReviews = vi
			.fn()
			.mockResolvedValueOnce([])
			.mockResolvedValueOnce([review('orb', 'Orb')]);
		vi.stubGlobal('electronAPI', { listSoulReviews });
		render(SettingsPanelSoulReview);
		await waitFor(() => expect(listSoulReviews).toHaveBeenCalledTimes(1));
		window.dispatchEvent(new Event('focus'));
		expect(await screen.findByRole('button', { name: 'Approve' })).toBeTruthy();
		expect(listSoulReviews).toHaveBeenCalledTimes(2);
	});
});
