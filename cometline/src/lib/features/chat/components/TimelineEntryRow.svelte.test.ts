// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { assistant, assistantLayout, thoughts, tool } from '../chat-items.test-helper';
import TimelineEntryRowHarness from './TimelineEntryRow.harness.svelte';

describe('TimelineEntryRow', () => {
	it('renders reasoning entry via ThinkingBlock', () => {
		const { timeline } = assistantLayout([
			assistant('a1', 'Done', { reasoning: thoughts('Let me think…') })
		]);
		render(TimelineEntryRowHarness, { props: { entry: timeline[0] } });
		expect(screen.getByText('Let me think…')).toBeTruthy();
	});

	it('renders tool entry with tool label', () => {
		const { timeline } = assistantLayout([assistant('a1'), tool('read_file')]);
		render(TimelineEntryRowHarness, { props: { entry: timeline[0] } });
		expect(screen.getByText('read_file')).toBeTruthy();
	});
});
