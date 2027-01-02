import type { ChatItem } from '#lib/types.js';
import { parseJobProposal, type JobProposal } from '#lib/features/jobs/parse-job-proposal.js';
import {
	looksLikeDiffArtifact,
	parseEditDiff,
	shouldRenderEditDiff,
	type DiffArtifact
} from '#lib/tools/parse-edit-diff.js';
import { parseTodos, type TodoItem } from './parse-ask-user';
import type { HandoffReply } from './parse-handoff-reply';

export type ToolChatItem = Extract<ChatItem, { type: 'tool' }>;

export interface InlinePreview {
	id: string;
	title: string;
	html: string;
}

/**
 * Where the thread wants a special tool: pinned under its reply, as a preview
 * below the response, as a chip, or inline in the timeline.
 */
export type SpecialTool =
	| { kind: 'job-proposal' | 'ask-user'; placement: 'pinned' }
	| { kind: 'artifact'; placement: 'preview'; preview: InlinePreview }
	| { kind: 'handoff'; placement: 'chip'; reply: HandoffReply }
	| { kind: 'todos'; placement: 'inline' };

export type SpecialToolKind = SpecialTool['kind'];

const JOB_PROPOSAL: SpecialTool = { kind: 'job-proposal', placement: 'pinned' };
const ASK_USER: SpecialTool = { kind: 'ask-user', placement: 'pinned' };
const TODOS: SpecialTool = { kind: 'todos', placement: 'inline' };

/** Recognizes tools the chat presents specially. Null means an ordinary tool. */
export function recognizeTool(item: ChatItem): SpecialTool | null {
	if (item.type !== 'tool' || item.error) return null;
	switch (item.toolName) {
		case 'ask_user':
			return item.pending ? ASK_USER : null;
		case 'propose_job':
			return item.pending ? null : JOB_PROPOSAL;
		case 'update_todos':
			return item.pending ? null : TODOS;
		case 'render_artifact': {
			const preview = inlinePreview(item);
			return preview ? { kind: 'artifact', placement: 'preview', preview } : null;
		}
		case 'handoff_space': {
			const reply = parseHandoffReply(item);
			return reply ? { kind: 'handoff', placement: 'chip', reply } : null;
		}
		default:
			return null;
	}
}

export function latestTool(items: readonly ChatItem[], kind: SpecialToolKind): ToolChatItem | null {
	for (let i = items.length - 1; i >= 0; i--) {
		const item = items[i];
		if (item.type === 'tool' && recognizeTool(item)?.kind === kind) return item;
	}
	return null;
}

export function toolTodos(item: ToolChatItem): TodoItem[] {
	if (recognizeTool(item)?.kind !== 'todos') return [];
	return parseTodos(typeof item.output === 'string' ? item.output : '');
}

export function toolJobProposal(item: ToolChatItem): JobProposal | null {
	if (recognizeTool(item)?.kind !== 'job-proposal') return null;
	return parseJobProposal(item.input, item.output);
}

export function toolEditDiff(item: ToolChatItem): DiffArtifact | null {
	if (item.pending || item.error) return null;
	const output = typeof item.output === 'string' ? item.output : '';
	if (shouldRenderEditDiff(item.toolName, output)) {
		const parsed = parseEditDiff(output);
		if (parsed) return parsed;
	}
	if (typeof item.input === 'string' && looksLikeDiffArtifact(item.input)) {
		return parseEditDiff(item.input);
	}
	return null;
}

function inlinePreview(tool: ToolChatItem): InlinePreview | null {
	if (tool.pending || tool.output !== 'Preview ready') return null;
	const { input } = tool;
	if (!input || typeof input !== 'object' || !('title' in input) || !('html' in input)) {
		return null;
	}
	const { title, html } = input;
	if (typeof title !== 'string' || typeof html !== 'string') return null;
	return { id: tool.toolId || tool.id, title, html };
}

function parseHandoffReply(item: ToolChatItem): HandoffReply | null {
	if (item.pending || !item.output) return null;
	try {
		const input: unknown = typeof item.input === 'string' ? JSON.parse(item.input) : item.input;
		const result: unknown = JSON.parse(item.output);
		if (!input || typeof input !== 'object' || !('to_persona_id' in input)) return null;
		if (!result || typeof result !== 'object' || !('session_id' in result)) return null;
		const personaId = typeof input.to_persona_id === 'string' && input.to_persona_id.trim();
		const sessionId = typeof result.session_id === 'string' && result.session_id.trim();
		if (!personaId || !sessionId) return null;
		const status = 'status' in result ? result.status : undefined;
		const reply = 'reply' in result ? result.reply : undefined;
		const pending = status === 'pending';
		const stored = status === undefined && typeof reply === 'string';
		if (!pending && !stored) return null;
		const id =
			'handoff_id' in result &&
			typeof result.handoff_id === 'string' &&
			result.handoff_id.trim();
		return { id: id ? `sent:${id}` : item.id, personaId, sessionId };
	} catch {
		return null;
	}
}
