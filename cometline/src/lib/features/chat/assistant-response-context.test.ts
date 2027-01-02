import { describe, expect, it } from 'vitest';
import {
	assistantResponseSource,
	buildAssistantResponseContext,
	normalizeAssistantSelection
} from './assistant-response-context';

describe('assistant response context', () => {
	it('builds the source from the assistant ordinal', () => {
		expect(assistantResponseSource('session-1', 2)).toBe('assistant-response://session-1/2');
	});

	it('normalizes the chip preview while preserving selected content', () => {
		const context = buildAssistantResponseContext({
			sessionId: 'session-1',
			ordinal: 1,
			selectedText: '  First line\n\n second   line  '
		});

		expect(context).toEqual({
			kind: 'message',
			title: 'First line second line',
			source: 'assistant-response://session-1/1',
			content: 'First line\n\n second   line'
		});
		expect(normalizeAssistantSelection(' one\n two ')).toBe('one two');
	});

	it('rejects empty selections and missing ordinals', () => {
		expect(
			buildAssistantResponseContext({
				sessionId: 'session-1',
				ordinal: 1,
				selectedText: '   '
			})
		).toBeNull();
		expect(assistantResponseSource('session-1', 0)).toBeNull();
	});
});
