import type { ChatItem } from '#lib/types.js';
import { layoutThread, type ThreadLayoutOptions } from './thread-layout';

type Item<T extends ChatItem['type']> = Extract<ChatItem, { type: T }>;

export function user(id: string, text = `ask ${id}`): Item<'user'> {
	return { id, type: 'user', text };
}

export function assistant(
	id: string,
	text = `reply ${id}`,
	extra: Partial<Item<'assistant'>> = {}
): Item<'assistant'> {
	return { id, type: 'assistant', text, ...extra };
}

export function thoughts(...texts: string[]): Item<'assistant'>['reasoning'] {
	return { segments: texts.map((text) => ({ text, pending: false })) };
}

export function tool(id: string, extra: Partial<Item<'tool'>> = {}): Item<'tool'> {
	return { id, type: 'tool', toolName: id, input: {}, output: 'ok', pending: false, ...extra };
}

export function jobTool(id: string, extra: Partial<Item<'tool'>> = {}): Item<'tool'> {
	return tool(id, {
		toolName: 'propose_job',
		input: { description: `job ${id}` },
		output: '{}',
		...extra
	});
}

export function askTool(id: string, extra: Partial<Item<'tool'>> = {}): Item<'tool'> {
	return tool(id, { toolName: 'ask_user', output: undefined, pending: true, ...extra });
}

export function artifactTool(id: string, extra: Partial<Item<'tool'>> = {}): Item<'tool'> {
	return tool(id, {
		toolName: 'render_artifact',
		input: { title: 'Chart', html: '<p>Data</p>' },
		output: 'Preview ready',
		...extra
	});
}

export function handoffTool(
	id: string,
	persona = 'kitty',
	extra: Partial<Item<'tool'>> = {}
): Item<'tool'> {
	return tool(id, {
		toolName: 'handoff_space',
		input: { to_persona_id: persona },
		output: '{"session_id":"chat","status":"pending"}',
		...extra
	});
}

export function received(id: string, persona = 'kitty'): NonNullable<Item<'assistant'>['handoff']> {
	return { id: `received:${id}`, personaId: persona, sessionId: 'chat', status: 'completed' };
}

export function memory(id: string, ...contents: string[]): Item<'memory'> {
	return {
		id,
		type: 'memory',
		memories: contents.map((content, index) => ({
			id: `${id}-${index}`,
			kind: 'fact',
			bucket: 'semantic',
			content,
			similarity: 1,
			effective_weight: 1
		}))
	};
}

export function subagent(id: string, extra: Partial<Item<'subagent'>> = {}): Item<'subagent'> {
	return {
		id,
		type: 'subagent',
		childSessionId: `child-${id}`,
		purpose: `purpose ${id}`,
		agentName: id,
		status: 'completed',
		progress: [],
		pending: false,
		...extra
	};
}

export function failure(id: string): Item<'error'> {
	return { id, type: 'error', text: `boom ${id}` };
}

export function status(id: string): Item<'status'> {
	return { id, type: 'status', text: `note ${id}` };
}

export function assistantLayouts(items: readonly ChatItem[], options?: ThreadLayoutOptions) {
	return layoutThread(items, options).turns.flatMap((turn) =>
		turn.rows.flatMap((row) => (row.kind === 'assistant' ? [row.assistant] : []))
	);
}

export function assistantLayout(items: readonly ChatItem[], options?: ThreadLayoutOptions) {
	return assistantLayouts(items, options)[0];
}
