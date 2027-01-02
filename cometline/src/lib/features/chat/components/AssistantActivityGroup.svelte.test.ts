// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { assistant, assistantLayout, thoughts } from '../chat-items.test-helper';
import AssistantActivityGroupHarness from './AssistantActivityGroup.harness.svelte';

function timelineOf(...texts: string[]) {
	return assistantLayout([assistant('a1', 'Hello', { reasoning: thoughts(...texts) })]).timeline;
}

describe('AssistantActivityGroup', () => {
	it('toggles aria-expanded when parent toggle is clicked', async () => {
		let expanded = false;
		const onToggleParent = vi.fn(() => {
			expanded = !expanded;
		});

		const { container, rerender } = render(AssistantActivityGroupHarness, {
			props: {
				timeline: timelineOf('Planning…'),
				parentExpanded: expanded,
				onToggleParent
			}
		});

		const toggle = container.querySelector('.activity-group-toggle') as HTMLButtonElement;
		expect(toggle.getAttribute('aria-expanded')).toBe('false');

		await fireEvent.click(toggle);
		expect(onToggleParent).toHaveBeenCalledOnce();

		await rerender({
			timeline: timelineOf('Planning…'),
			parentExpanded: true,
			onToggleParent
		});
		expect(
			container.querySelector('.activity-group-toggle')?.getAttribute('aria-expanded')
		).toBe('true');
	});

	it('shows one collapsed Thinking block for consecutive segments', async () => {
		const { container } = render(AssistantActivityGroupHarness, {
			props: {
				timeline: timelineOf('first thought', 'second thought', 'third thought'),
				parentExpanded: true
			}
		});

		const thinking = container.querySelector('.thinking-toggle');
		expect(container.querySelectorAll('.activity-group-toggle')).toHaveLength(1);
		expect(container.querySelectorAll('.thinking-toggle')).toHaveLength(1);
		expect(thinking?.getAttribute('aria-expanded')).toBe('false');
		expect(container.textContent).not.toContain('first thought');
		expect(container.textContent).not.toContain('third thought');
	});
});
