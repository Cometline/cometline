// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';

import SettingsPanelOrbSoulReview from './SettingsPanelOrbSoulReview.svelte';

const pendingProposal = {
	ok: true as const,
	hasProposal: true as const,
	meta: { reason: 'Clearer handoff rules', proposed_at: 1, base_hash: 'abc' },
	currentContent: 'before',
	proposedContent: 'after',
	stale: false,
	oversized: false,
	history: [] as const
};

describe('SettingsPanelOrbSoulReview', () => {
	it('shows approve and reject actions for a pending proposal', async () => {
		vi.stubGlobal('electronAPI', {
			getOrbSoulProposal: vi.fn().mockResolvedValue(pendingProposal),
			onOrbSoulProposalChanged: () => () => {}
		});
		render(SettingsPanelOrbSoulReview);
		expect(await screen.findByRole('button', { name: 'Approve' })).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Reject' })).toBeTruthy();
		expect(screen.getByText('Clearer handoff rules')).toBeTruthy();
		vi.unstubAllGlobals();
	});

	it('reloads the proposal when the window gains focus', async () => {
		const getOrbSoulProposal = vi
			.fn()
			.mockResolvedValueOnce({ ok: true, hasProposal: false, history: [] })
			.mockResolvedValueOnce(pendingProposal);
		vi.stubGlobal('electronAPI', {
			getOrbSoulProposal,
			onOrbSoulProposalChanged: () => () => {}
		});
		render(SettingsPanelOrbSoulReview);
		await waitFor(() => expect(getOrbSoulProposal).toHaveBeenCalledTimes(1));
		window.dispatchEvent(new Event('focus'));
		expect(await screen.findByRole('button', { name: 'Approve' })).toBeTruthy();
		expect(getOrbSoulProposal).toHaveBeenCalledTimes(2);
		vi.unstubAllGlobals();
	});
});
