// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';

import SettingsPanelOrbSoulReview from './SettingsPanelOrbSoulReview.svelte';

describe('SettingsPanelOrbSoulReview', () => {
	it('shows approve and reject actions for a pending proposal', async () => {
		vi.stubGlobal('electronAPI', {
			getOrbSoulProposal: vi.fn().mockResolvedValue({
				ok: true,
				hasProposal: true,
				meta: { reason: 'Clearer handoff rules', proposed_at: 1, base_hash: 'abc' },
				currentContent: 'before',
				proposedContent: 'after',
				stale: false,
				history: []
			}),
			onOrbSoulProposalChanged: () => () => {}
		});
		render(SettingsPanelOrbSoulReview);
		expect(await screen.findByRole('button', { name: 'Approve' })).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Reject' })).toBeTruthy();
		expect(screen.getByText('Clearer handoff rules')).toBeTruthy();
		vi.unstubAllGlobals();
	});
});
