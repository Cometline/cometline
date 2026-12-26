// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HandoffReply } from '../parse-handoff-reply';

const { switchSpace } = vi.hoisted(() => ({
	switchSpace: vi.fn()
}));

vi.mock('#lib/actions/switch-space.js', () => ({ switchSpace }));
vi.mock('#lib/stores/settings.svelte.js', () => ({
	settingsStore: {
		settings: {
			app: {
				personas: {
					custom: [{ id: 'kitty', name: 'Kitty', avatarToken: '', avatarPath: '' }]
				}
			}
		}
	}
}));

const handoff: HandoffReply = {
	personaId: 'kitty',
	sessionId: 'kitty-chat',
	reply: 'merged the PR'
};

describe('handoff reply card', () => {
	beforeEach(() => {
		switchSpace.mockReset();
	});

	it('shows the avatar and Messaged name without the reply', () => {
		const { container } = render(Card, { handoff });
		expect(screen.getByRole('button', { name: 'Open conversation with Kitty' })).toBeTruthy();
		const mark = container.querySelector('img, svg, .glyph');
		expect(mark).toBeTruthy();
		expect(mark?.getAttribute('src') ?? 'face').not.toBe('');
		expect(screen.queryByText('merged the PR')).toBeNull();
		expect(switchSpace).not.toHaveBeenCalled();
	});

	it('opens that conversation on click', async () => {
		render(Card, { handoff });
		await fireEvent.click(screen.getByRole('button', { name: 'Open conversation with Kitty' }));
		expect(switchSpace).toHaveBeenCalledWith('kitty', 'kitty-chat');
	});
});

import Card from './HandoffReplyCard.svelte';
