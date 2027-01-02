// @vitest-environment jsdom
import { render } from '@testing-library/svelte';
import { expect, it } from 'vitest';
import { mockChatTurnContext } from '../chat-turn-context.test-helper';
import { buildThinkingAttribution, type ToolChatItem } from '../thinking-attribution';
import AssistantStack from './AssistantStack.svelte';

it('mounts one preview per completed call below the response, outside the activity fold', async () => {
	const item = { type: 'assistant' as const, id: 'a', text: 'Results' };
	const read: ToolChatItem = {
		type: 'tool',
		id: 'read',
		toolName: 'read_file',
		input: {},
		output: 'ok'
	};
	const input = { title: 'Chart', html: '<p>Points</p>' };
	const call: ToolChatItem = {
		type: 'tool',
		id: 't1',
		toolId: 'call1',
		toolName: 'render_artifact',
		input,
		pending: true
	};
	function context(...calls: ToolChatItem[]) {
		const threadItems = [item, read, ...calls];
		return mockChatTurnContext({
			threadItems,
			thinkingForAssistant: buildThinkingAttribution(threadItems)
		});
	}
	const { container, rerender } = render(AssistantStack, {
		props: { item, context: context(call), showActivitySpinner: false }
	});
	expect(container.querySelector('iframe')).toBeNull();
	const ready = { ...call, pending: false, output: 'Preview ready' };
	await rerender({ context: context(ready) });
	const frame = container.querySelector('iframe');
	expect(frame?.title).toBe(input.title);
	expect(frame?.srcdoc).toContain(input.html);
	expect(container.querySelector('.assistant-bubble + dialog iframe')).toBe(frame);
	expect(container.querySelector('.activity-group iframe')).toBeNull();
	await rerender({
		context: context(ready, { ...ready, id: 'replay' }, { ...ready, id: 't2', toolId: 'call2' })
	});
	expect(container.querySelectorAll('iframe')).toHaveLength(2);
	expect(container.querySelector('iframe')).toBe(frame);
});
