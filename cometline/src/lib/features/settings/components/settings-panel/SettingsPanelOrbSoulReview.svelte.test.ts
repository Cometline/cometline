// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';

import SettingsPanelOrbSoulReview from './SettingsPanelOrbSoulReview.svelte';
import { orbSoulProposalStore } from '#lib/stores/orb-soul-proposal.svelte.js';

describe('SettingsPanelOrbSoulReview', () => {
	it('shows approve and reject actions for a pending proposal', async () => {
		vi.spyOn(orbSoulProposalStore, 'state', 'get').mockReturnValue({
			ok: true,
			hasProposal: true,
			meta: { reason: 'Clearer handoff rules', proposed_at: 1, base_hash: 'abc' },
			currentContent: 'before',
			proposedContent: 'after',
			stale: false
		});
		vi.spyOn(orbSoulProposalStore, 'history', 'get').mockReturnValue([]);
		render(SettingsPanelOrbSoulReview);
		expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Reject' })).toBeTruthy();
		expect(screen.getByText('Clearer handoff rules')).toBeTruthy();
	});
});
