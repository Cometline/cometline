import { describe, expect, it } from 'vitest';
import { artifactTool, askTool, handoffTool, jobTool, tool, user } from './chat-items.test-helper';
import {
	latestTool,
	recognizeTool,
	toolEditDiff,
	toolJobProposal,
	toolTodos
} from './special-tools';

const todos = (id: string, content: string) =>
	tool(id, {
		toolName: 'update_todos',
		output: JSON.stringify({ todos: [{ id: '1', content, status: 'pending' }] })
	});

describe('recognizeTool', () => {
	it('classifies special tools by name and state', () => {
		expect(recognizeTool(jobTool('j'))).toEqual({ kind: 'job-proposal', placement: 'pinned' });
		expect(recognizeTool(askTool('q'))).toEqual({ kind: 'ask-user', placement: 'pinned' });
		expect(recognizeTool(todos('d', 'x'))).toEqual({ kind: 'todos', placement: 'inline' });
		expect(recognizeTool(artifactTool('p', { toolId: 'call' }))).toEqual({
			kind: 'artifact',
			placement: 'preview',
			preview: { id: 'call', title: 'Chart', html: '<p>Data</p>' }
		});
		expect(recognizeTool(handoffTool('h'))).toEqual({
			kind: 'handoff',
			placement: 'chip',
			reply: { id: 'h', personaId: 'kitty', sessionId: 'chat' }
		});
	});

	it.each([
		user('u'),
		tool('read_file'),
		jobTool('j', { pending: true }),
		jobTool('j', { error: 'x' }),
		askTool('q', { pending: false }),
		askTool('q', { error: 'x' }),
		{ ...todos('d', 'x'), pending: true },
		artifactTool('p', { input: '{"title":"a","html":"b"}' }),
		artifactTool('p', { input: { title: 'a', html: 1 } }),
		handoffTool('h', 'kitty', { pending: true }),
		handoffTool('h', 'kitty', { output: undefined }),
		handoffTool('h', 'kitty', { output: '{"session_id":"chat"}' }),
		handoffTool('h', 'kitty', { input: {} })
	])('treats $toolName as ordinary (%#)', (item) => {
		expect(recognizeTool(item)).toBeNull();
	});

	it('reads legacy and identified handoffs', () => {
		const legacy = handoffTool('h', 'kitty', {
			input: '{"to_persona_id":" kitty "}',
			output: '{"session_id":"chat","reply":"ok"}'
		});
		expect(recognizeTool(legacy)).toMatchObject({ reply: { id: 'h', personaId: 'kitty' } });
		const identified = handoffTool('h', 'kitty', {
			output: '{"session_id":"chat","status":"pending","handoff_id":"42"}'
		});
		expect(recognizeTool(identified)).toMatchObject({ reply: { id: 'sent:42' } });
	});
});

describe('special tool content', () => {
	it('finds the latest recognized tool of a kind', () => {
		const open = askTool('q1');
		const items = [askTool('q0'), open, askTool('q2', { pending: false }), user('u')];
		expect(latestTool(items, 'ask-user')).toBe(open);
		expect(latestTool(items, 'todos')).toBeNull();
	});

	it('parses content only for the matching tool', () => {
		expect(toolTodos(todos('d', 'ship'))).toEqual([
			{ id: '1', content: 'ship', status: 'pending' }
		]);
		expect(toolTodos({ ...todos('d', 'ship'), toolName: 'other' })).toEqual([]);
		expect(toolJobProposal(jobTool('j'))?.description).toBe('job j');
		expect(toolJobProposal(jobTool('j', { pending: true }))).toBeNull();
	});

	it('reads diffs from output or input of settled tools', () => {
		const diff = 'edited a.go (+1 -0)\n*** Begin Diff\n+x\n*** End Diff';
		expect(toolEditDiff(tool('edit_file', { output: diff }))?.path).toBe('a.go');
		expect(toolEditDiff(tool('other', { input: diff }))?.path).toBe('a.go');
		expect(toolEditDiff(tool('edit_file', { output: diff, pending: true }))).toBeNull();
		expect(toolEditDiff(tool('other'))).toBeNull();
	});
});
