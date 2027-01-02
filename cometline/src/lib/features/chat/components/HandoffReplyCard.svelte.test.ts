// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HandoffReply } from '../parse-handoff-reply';

const { switchSpace } = vi.hoisted(() => ({
	switchSpace: vi.fn()
}));

vi.mock('#lib/actions/switch-space.js', () => ({ switchSpace }));
vi.mock('#lib/stores/settings.svelte.js', async () => {
	const { rosterWith } = await import('#lib/personas/roster.test-helper.js');
	return {
		settingsStore: {
			settings: {
				app: {
					personas: rosterWith([{ id: 'kitty', name: 'Kitty' }])
				}
			}
		}
	};
});

const handoff: HandoffReply = {
	id: 'handoff',
	personaId: 'kitty',
	sessionId: 'kitty-chat'
};

describe('handoff reply card', () => {
	beforeEach(() => {
		switchSpace.mockReset();
	});

	it('shows the avatar and Messaged name without the reply', () => {
		const { container } = render(Card, { handoff });
		expect(screen.getByRole('button', { name: 'Open conversation with Kitty' })).toBeTruthy();
		expect(screen.getByText('Messaged')).toBeTruthy();
		const mark = container.querySelector('img, svg, .glyph');
		expect(mark).toBeTruthy();
		expect(mark?.getAttribute('src') ?? 'face').not.toBe('');
		expect(screen.queryByText('merged the PR')).toBeNull();
		expect(switchSpace).not.toHaveBeenCalled();
	});

	it.each([
		['minako', 'Minako'],
		['ghost', 'ghost']
	])('names %s as %s and still draws an avatar', (personaId, name) => {
		const { container } = render(Card, { handoff: { ...handoff, personaId } });
		expect(screen.getByRole('button', { name: `Open conversation with ${name}` })).toBeTruthy();
		expect(container.querySelector('svg')).toBeTruthy();
	});

	it.each(['completed', 'failed', 'cancelled'] as const)(
		'opens the originating conversation for a %s handoff',
		async (status) => {
			render(Card, { handoff: { ...handoff, status } });
			expect(screen.queryByText('Messaged')).toBeNull();
			if (status !== 'completed') expect(screen.getByText(`(${status})`)).toBeTruthy();
			await fireEvent.click(screen.getByText('Message from'));
			expect(switchSpace).toHaveBeenCalledWith('kitty', 'kitty-chat');
		}
	);

	it('opens that conversation on click', async () => {
		render(Card, { handoff });
		await fireEvent.click(screen.getByRole('button', { name: 'Open conversation with Kitty' }));
		expect(switchSpace).toHaveBeenCalledWith('kitty', 'kitty-chat');
	});
});

import Card from './HandoffReplyCard.svelte';
