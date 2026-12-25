// @vitest-environment jsdom
import { fireEvent, render, waitFor } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { ToolChatItem } from '../thinking-attribution';
import ToolFoldPanel from './ToolFoldPanel.svelte';

const switchSpace = vi.hoisted(() => vi.fn());
vi.mock('#lib/actions/switch-space.js', () => ({ switchSpace }));

const handoff: ToolChatItem = {
	id: 'handoff',
	type: 'tool',
	toolName: 'handoff_space',
	input: { to_persona_id: 'souma', text: 'Private request', target_session_id: 'requested' },
	output: JSON.stringify({ session_id: 'destination', reply: '<strong>All good.</strong>' })
};

function renderTool(item: ToolChatItem, expanded = false) {
	return render(ToolFoldPanel, {
		props: { item, label: item.toolName, expanded, onToggle: vi.fn() }
	});
}

describe('ToolFoldPanel handoff replies', () => {
	it('shows the recipient and literal reply without expanding a tool or echoing its payload', () => {
		const { getByText, container } = renderTool(handoff);
		expect(getByText(/Souma/)).toBeTruthy();
		expect(getByText('<strong>All good.</strong>')).toBeTruthy();
		expect(container.textContent).not.toContain('Private request');
		expect(container.textContent).not.toContain('session_id');
	});

	it('opens the returned conversation only on request and waits for the switch', async () => {
		let finish!: (opened: boolean) => void;
		switchSpace.mockReturnValueOnce(new Promise<boolean>((resolve) => (finish = resolve)));
		const { getByRole } = renderTool({ ...handoff, input: JSON.stringify(handoff.input) });
		const open = getByRole('button', { name: /Open conversation.*Souma/ });
		expect(switchSpace).not.toHaveBeenCalled();
		await fireEvent.click(open);
		expect(switchSpace).toHaveBeenCalledWith('souma', 'destination');
		expect(open).toBeDisabled();
		finish(true);
		await waitFor(() => expect(open).toBeEnabled());
	});

	it.each([
		{ overrides: { pending: true, output: undefined }, text: 'Running…' },
		{ overrides: { error: 'Delivery failed' }, text: 'Delivery failed' },
		{ overrides: { output: '{"reply":"No destination"}' }, text: '{"reply":"No destination"}' }
	])('keeps the generic tool panel for $text', ({ overrides, text }) => {
		const { getByText, queryByRole } = renderTool({ ...handoff, ...overrides }, true);
		expect(getByText('handoff_space')).toBeTruthy();
		expect(getByText(text)).toBeTruthy();
		expect(queryByRole('button', { name: /Open conversation/ })).toBeNull();
	});
});
