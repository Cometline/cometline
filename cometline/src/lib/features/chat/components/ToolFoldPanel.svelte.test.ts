// @vitest-environment jsdom
import { render } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { ToolChatItem } from '../thinking-attribution';
import ToolFoldPanel from './ToolFoldPanel.svelte';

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
	it('does not render a handoff chip inside the tool fold', () => {
		const { container } = renderTool(handoff);
		expect(container.textContent).not.toContain('Souma');
		expect(container.textContent).not.toContain('Private request');
		expect(container.textContent).not.toContain('session_id');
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
