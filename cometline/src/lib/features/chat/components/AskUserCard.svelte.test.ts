// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskUserRequest } from '#lib/features/chat/parse-ask-user.js';
import AskUserCard from './AskUserCard.svelte';

vi.mock('#lib/client/cometmind.js', () => ({
	answerQuestion: vi.fn(() => Promise.resolve())
}));

const request: AskUserRequest = {
	id: 'q-1',
	questions: [
		{
			header: 'Sound',
			question: 'Which cue?',
			multiple: false,
			options: [
				{ label: 'Chime', description: '' },
				{ label: 'Silent', description: '' }
			]
		}
	]
};

function press(key: string) {
	window.dispatchEvent(new KeyboardEvent('keydown', { key }));
}

describe('AskUserCard Other', () => {
	beforeEach(() => {
		Element.prototype.scrollIntoView = () => {};
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	it('does not send when Enter only confirms an IME candidate', async () => {
		const { answerQuestion } = await import('#lib/client/cometmind.js');
		render(AskUserCard, { request, sessionId: 's-1' });

		await waitFor(() => screen.getByRole('button', { name: /Other/ }));
		await fireEvent.click(screen.getByRole('button', { name: /Other/ }));
		const field = await screen.findByPlaceholderText('Type your own answer');
		await fireEvent.input(field, { target: { value: '選字' } });
		field.focus();
		await fireEvent.compositionStart(field);
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229 }));
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }));

		expect(answerQuestion).not.toHaveBeenCalled();
	});

	it('opens the Other field on Enter and sends only on the next Enter', async () => {
		const { answerQuestion } = await import('#lib/client/cometmind.js');
		render(AskUserCard, { request, sessionId: 's-1' });

		await waitFor(() => screen.getByRole('button', { name: /Other/ }));
		press('ArrowDown');
		press('ArrowDown');
		await waitFor(() =>
			expect(screen.getByRole('button', { name: /Other/ }).className).toContain('cursor')
		);
		press('Enter');
		expect(answerQuestion).not.toHaveBeenCalled();
		await waitFor(() =>
			expect(screen.queryByPlaceholderText('Type your own answer')).not.toBeNull()
		);

		const field = screen.getByPlaceholderText('Type your own answer');
		await fireEvent.input(field, { target: { value: 'a soft ping' } });
		field.focus();
		press('Enter');

		expect(answerQuestion).toHaveBeenCalledWith('s-1', 'q-1', [
			{ selected: [], other: 'a soft ping' }
		]);
	});
});
