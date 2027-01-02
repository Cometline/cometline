// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ChatItem } from '#lib/types.js';
import type { ChatState } from '#lib/stores/chat/chat-state.svelte.js';
import {
	artifactTool,
	askTool,
	assistant,
	failure,
	handoffTool,
	jobTool,
	memory,
	received,
	status,
	subagent,
	thoughts,
	tool,
	user
} from '../chat-items.test-helper';
import { sessionStore } from '#lib/stores/session.svelte.js';
import { shellStore } from '#lib/stores/shell.svelte.js';
import type { Session } from '#lib/types.js';
import ChatThread from './ChatThread.svelte';

const store = vi.hoisted(() => ({ state: null as ChatState | null }));

vi.mock('#lib/stores/chat/chat-state.svelte.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/stores/chat/chat-state.svelte.js')>();
	return {
		createChatState: () => (store.state = actual.createChatState())
	};
});

type Flight = {
	streaming?: boolean;
	awaitingFirstAssistant?: boolean;
	firstTurnFlightDone?: boolean;
	firstTurnHandoffPending?: boolean;
};

const SESSION = 'session-layout';

function text(node: Element | null | undefined) {
	return (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

async function settle() {
	await tick();
	await new Promise((resolve) => setTimeout(resolve, 0));
	await tick();
}

function show(items: ChatItem[], streaming = false) {
	const state = store.state!;
	state.sessionID = SESSION;
	state.sessionCache.set(SESSION, items);
	state.items = items;
	state.streamingSessionIds = new Set(streaming ? [SESSION] : []);
}

async function mount(items: ChatItem[], { streaming = false, ...flight }: Flight = {}) {
	show(items, streaming);
	const view = render(ChatThread, { props: { sessionId: SESSION, ...flight } });
	await settle();
	return view;
}

async function expandAll(root: Element) {
	for (const selector of ['.activity-group-toggle', '.fold-toggle:not(.activity-group-toggle)']) {
		for (const toggle of root.querySelectorAll<HTMLButtonElement>(selector)) {
			if (!toggle.disabled && toggle.getAttribute('aria-expanded') === 'false') {
				await fireEvent.click(toggle);
			}
		}
		await settle();
	}
}

function label(panel: Element) {
	return text(panel.querySelector('.fold-toggle span')).replace(' → ', ':');
}

function memories(panel: Element) {
	return [...panel.querySelectorAll('.memory-content')].map(text).join('+');
}

function entry(node: Element): string {
	const has = (name: string) => node.classList.contains(name);
	const toggle = node.querySelector<HTMLButtonElement>('.fold-toggle');
	const locked = toggle?.disabled ? '!' : '';
	if (has('timeline-child')) return entry(node.firstElementChild!);
	if (has('hidden-indicator')) return text(node);
	if (has('thinking-panel')) return `think${locked}(${text(node.querySelector('p'))})`;
	if (has('memory-panel')) return `memory(${memories(node)})`;
	if (has('subagent-panel')) return `subagent${locked}(${label(node)})`;
	if (has('activity-error')) return `error(${text(node.querySelector('p'))})`;
	if (has('tool-fold-panel')) {
		const job = node.querySelector('.job-propose-card .field-value');
		const todo = node.querySelector('.todo-card');
		const detail = job ? `=${text(job)}` : todo ? `=${text(todo)}` : '';
		return `tool${locked}(${label(node)}${detail})`;
	}
	if (has('activity-group')) {
		const body = node.querySelector('.activity-group-body');
		return `group[${body ? [...body.children].map(entry).join(', ') : label(node)}]`;
	}
	if (node.tagName === 'DIALOG') return `preview(${node.getAttribute('aria-label')})`;
	if (has('assistant-bubble')) return `text(${text(node)})`;
	if (has('message-actions') || has('handoff-replies')) {
		const chips = [...node.querySelectorAll('.handoff-reply')].map(
			(chip) => `chip(${text(chip)})`
		);
		return (has('message-actions') ? ['copy', ...chips] : chips).join(' ');
	}
	if (has('assistant-thinking-wait')) return 'wait';
	return `?${node.className}`;
}

function row(node: Element): string {
	const has = (name: string) => node.classList.contains(name);
	const run = has('continuation-row') ? '+' : '';
	if (has('user-row')) return `user${run}(${text(node.querySelector('.user-bubble'))})`;
	if (has('tool-row')) return `row${run} ${entry(node.querySelector('.tool-fold-panel')!)}`;
	if (has('subagent-row')) return `row${run} ${entry(node.querySelector('.subagent-panel')!)}`;
	if (has('handoff-row')) return `row chip(${text(node)})`;
	if (has('status')) return `status(${text(node)})`;
	if (node.querySelector('.memory-card')) return `row memory(${memories(node)})`;
	if (node.querySelector('.error-card'))
		return `row error(${text(node.querySelector('.error-text'))})`;
	if (has('thread-latest-sentinel')) return 'latest';
	if (has('assistant-row')) {
		const avatar = node.querySelector<HTMLElement>('.avatar-mini');
		const flags = [
			avatar ? 'avatar' : 'gutter',
			has('flight-placeholder') ? 'placeholder' : '',
			node.getAttribute('aria-hidden') ? 'aria-hidden' : '',
			avatar?.style.visibility === 'hidden' ? 'flight-hidden' : '',
			node.querySelector('.first-turn-destination-hidden') ? 'destination-hidden' : ''
		].filter(Boolean);
		const stack = node.querySelector('.assistant-stack')!;
		const body = [...stack.children].map(entry).join(' ');
		const kind = avatar?.dataset.flightTarget ? 'slot' : `assistant${run}`;
		return `${kind}<${flags.join(' ')}>[${body}]`;
	}
	return `?${node.className}`;
}

function outline(root: Element): string[] {
	const lines: string[] = [];
	for (const child of root.querySelector('.thread-messages')?.children ?? []) {
		if (!child.classList.contains('thread-virtual')) {
			lines.push(row(child));
			continue;
		}
		for (const turn of child.querySelectorAll<HTMLElement>('.thread-turn')) {
			lines.push(`# ${turn.dataset.turnId}`);
			for (const item of turn.children) lines.push(`  ${row(item)}`);
		}
	}
	return lines;
}

async function rendered(items: ChatItem[], flight?: Flight) {
	const { container } = await mount(items, flight);
	await expandAll(container);
	return outline(container);
}

beforeAll(() => {
	Element.prototype.scrollIntoView = () => {};
	Element.prototype.scrollTo = () => {};
});

afterEach(() => {
	cleanup();
	show([]);
});

describe('ChatThread placement', () => {
	it('keeps a leading status note before the first turn', async () => {
		expect(
			await rendered([status('s0'), user('u1')], {
				streaming: true,
				awaitingFirstAssistant: true,
				firstTurnHandoffPending: true
			})
		).toEqual([
			'# orphan:s0',
			'  status(note s0)',
			'# u1',
			'  user(ask u1)',
			'  slot<avatar placeholder aria-hidden flight-hidden destination-hidden>[wait]',
			'  latest'
		]);
	});

	it('locks pending reasoning and subagents', async () => {
		expect(
			await rendered([
				user('u1'),
				assistant('a1', '', { reasoning: { segments: [{ text: 'hm', pending: true }] } }),
				subagent('s1', { status: 'running' })
			])
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[group[think!(), subagent!(s1)]]',
			'  latest'
		]);
	});

	it('renders user and assistant turns with one avatar per assistant run', async () => {
		expect(
			await rendered([
				user('u1'),
				assistant('a1'),
				assistant('a2'),
				status('s1'),
				assistant('a3'),
				user('u2'),
				user('u3'),
				assistant('a4')
			])
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[text(reply a1) copy]',
			'  assistant+<gutter>[text(reply a2) copy]',
			'  status(note s1)',
			'  assistant+<gutter>[text(reply a3) copy]',
			'# u2',
			'  user(ask u2)',
			'# u3',
			'  user(ask u3)',
			'  assistant<avatar>[text(reply a4) copy]',
			'  latest'
		]);
	});

	it('hides empty assistants but lets them consume the avatar run', async () => {
		expect(
			await rendered([
				user('u1'),
				assistant('a1', ''),
				user('u2'),
				assistant('a2', ''),
				assistant('a3')
			])
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'# u2',
			'  user(ask u2)',
			'  assistant+<gutter>[text(reply a3) copy]',
			'  latest'
		]);
	});

	it('keeps an empty row for whitespace-only text', async () => {
		expect(await rendered([user('u1'), assistant('a1', '   ')])).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[]',
			'  latest'
		]);
	});

	it('orders memory, interleaved reasoning and tools, subagents, then errors', async () => {
		expect(
			await rendered([
				user('u1'),
				memory('m1', 'alpha'),
				assistant('a1', 'done', { reasoning: thoughts('one', 'two', 'three') }),
				failure('e1'),
				subagent('s1'),
				tool('t1', { afterSegment: 0 }),
				tool('t2', { afterSegment: 2 }),
				tool('t3', { afterSegment: 2 })
			])
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[group[memory(alpha), think(one), tool(t1:success), think(two three), tool(t2:success), tool(t3:success), subagent(s1), error(boom e1)] text(done) copy]',
			'  latest'
		]);
	});

	it('merges consecutive reasoning inside a group', async () => {
		expect(
			await rendered([
				user('u1'),
				assistant('a1', '', { reasoning: thoughts('one', 'two') }),
				tool('t1', { afterSegment: 1 })
			])
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[group[think(one two), tool(t1:success)]]',
			'  latest'
		]);
	});

	it('attaches memory that follows the assistant', async () => {
		expect(
			await rendered([user('u1'), assistant('a1'), memory('m1', 'alpha'), tool('t1')])
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[group[memory(alpha), tool(t1:success)] text(reply a1) copy]',
			'  latest'
		]);
	});

	it('leaves orphaned activity as standalone rows', async () => {
		expect(
			await rendered([
				status('s0'),
				tool('t0'),
				subagent('s1'),
				failure('e0'),
				memory('m0', 'alpha'),
				user('u1'),
				memory('m1', 'beta'),
				status('s2'),
				assistant('a1'),
				status('s3'),
				tool('t1'),
				subagent('s4'),
				failure('e1'),
				memory('m2', 'gamma')
			])
		).toEqual([
			'# orphan:s0',
			'  status(note s0)',
			'  row tool(t0:success)',
			'  row+ subagent(s1)',
			'  row error(boom e0)',
			'  row memory(alpha)',
			'# u1',
			'  user(ask u1)',
			'  row memory(beta)',
			'  status(note s2)',
			'  assistant<avatar>[text(reply a1) copy]',
			'  status(note s3)',
			'  row+ tool(t1:success)',
			'  row+ subagent(s4)',
			'  row error(boom e1)',
			'  row memory(gamma)',
			'  latest'
		]);
	});

	it('keeps only the last of several memories before an assistant', async () => {
		expect(
			await rendered([
				user('u1'),
				memory('m1', 'alpha'),
				memory('m2', 'beta'),
				assistant('a1')
			])
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  row memory(alpha)',
			'  assistant<avatar>[group[memory(beta)] text(reply a1) copy]',
			'  latest'
		]);
	});

	it('leaves an empty memory before an assistant standalone', async () => {
		expect(await rendered([user('u1'), memory('m1'), assistant('a1')])).toEqual([
			'# u1',
			'  user(ask u1)',
			'  row memory()',
			'  assistant<avatar>[text(reply a1) copy]',
			'  latest'
		]);
	});

	it('leaves superseded memories as standalone rows', async () => {
		expect(
			await rendered([
				user('u1'),
				memory('m1', 'alpha'),
				assistant('a1'),
				memory('m2', 'beta'),
				memory('m3', 'gamma')
			])
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  row memory(alpha)',
			'  assistant<avatar>[group[memory(gamma)] text(reply a1) copy]',
			'  row memory(beta)',
			'  latest'
		]);
	});

	it('pins consecutive job proposals and pending questions under the reply', async () => {
		expect(
			await rendered([
				user('u1'),
				assistant('a1'),
				memory('m1', 'alpha'),
				jobTool('j1'),
				askTool('q1'),
				jobTool('j2'),
				tool('t1')
			])
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[group[memory(alpha), tool(t1:success)] text(reply a1) tool(propose_job:success=job j1) tool(ask_user:running) tool(propose_job:success=job j2) copy]',
			'  latest'
		]);
	});

	it('shows an empty assistant that owns a pinned card', async () => {
		expect(await rendered([user('u1'), assistant('a1', ''), jobTool('j1')])).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[tool(propose_job:success=job j1)]',
			'  latest'
		]);
	});

	it('moves pinnable tools after other activity to standalone rows', async () => {
		expect(
			await rendered([
				user('u1'),
				assistant('a1'),
				tool('t1'),
				jobTool('j1'),
				user('u2'),
				assistant('a2'),
				subagent('s1'),
				askTool('q1'),
				user('u3'),
				assistant('a3'),
				failure('e1'),
				jobTool('j2'),
				user('u4'),
				assistant('a4'),
				handoffTool('h1'),
				jobTool('j3')
			])
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[group[tool(t1:success)] text(reply a1) copy]',
			'  row+ tool(propose_job:success=job j1)',
			'# u2',
			'  user(ask u2)',
			'  assistant<avatar>[group[subagent(s1)] text(reply a2) copy]',
			'  row+ tool(ask_user:running)',
			'# u3',
			'  user(ask u3)',
			'  assistant<avatar>[group[error(boom e1)] text(reply a3) copy]',
			'  row+ tool(propose_job:success=job j2)',
			'# u4',
			'  user(ask u4)',
			'  assistant<avatar>[text(reply a4) copy chip(Messaged kitty)]',
			'  row+ tool(propose_job:success=job j3)',
			'  latest'
		]);
	});

	it('treats unfinished proposals and answered questions as ordinary tools', async () => {
		expect(
			await rendered([
				user('u1'),
				assistant('a1'),
				jobTool('j1', { pending: true }),
				jobTool('j2', { error: 'nope' }),
				askTool('q1', { pending: false, output: 'yes' }),
				askTool('q2', { error: 'nope' }),
				tool('td', {
					toolName: 'update_todos',
					output: '{"todos":[{"id":"1","content":"ship","status":"pending"}]}'
				})
			])
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[group[tool!(propose_job:running), tool(propose_job:fail), tool(ask_user:success), tool!(ask_user:running), tool(update_todos:success=○ ship)] text(reply a1) copy]',
			'  latest'
		]);
	});

	it('puts handoff chips beside copy or alone', async () => {
		expect(
			await rendered([
				user('u1'),
				assistant('a1', 'sent', { handoff: received('r1', 'mochi') }),
				tool('t1'),
				handoffTool('h1'),
				failure('e1'),
				handoffTool('h2', 'luna'),
				assistant('a2', ''),
				handoffTool('h3'),
				assistant('a3', '', { handoff: received('r2') })
			])
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[group[tool(t1:success), error(boom e1)] text(sent) copy chip(Message from mochi) chip(Messaged kitty) chip(Messaged luna)]',
			'  assistant+<gutter>[chip(Messaged kitty)]',
			'  assistant+<gutter>[chip(Message from kitty)]',
			'  latest'
		]);
	});

	it('keeps unusable handoffs in the timeline', async () => {
		expect(
			await rendered([
				user('u1'),
				assistant('a1'),
				handoffTool('h1', 'kitty', { pending: true, output: undefined }),
				handoffTool('h2', 'kitty', { error: 'nope' }),
				handoffTool('h3', 'kitty', { output: 'not json' })
			])
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[group[tool!(handoff_space:running), tool(handoff_space:fail), tool(handoff_space:success)] text(reply a1) copy]',
			'  latest'
		]);
	});

	it('attaches a handoff across a status row', async () => {
		expect(
			await rendered([user('u1'), assistant('a1'), status('s1'), handoffTool('h1')])
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[text(reply a1) copy chip(Messaged kitty)]',
			'  status(note s1)',
			'  latest'
		]);
	});

	it('shows a handoff with no assistant before it in its own row', async () => {
		expect(await rendered([user('u1'), handoffTool('h1'), assistant('a1')])).toEqual([
			'# u1',
			'  user(ask u1)',
			'  row chip(Messaged kitty)',
			'  assistant+<gutter>[text(reply a1) copy]',
			'  latest'
		]);
	});

	it('places tools with a missing or out-of-range segment once', async () => {
		expect(
			await rendered([
				user('u1'),
				assistant('a1', 'done', { reasoning: thoughts('one') }),
				tool('t1', { afterSegment: 4 }),
				tool('t2')
			])
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[group[think(one), tool(t1:success), tool(t2:success)] text(done) copy]',
			'  latest'
		]);
	});

	it('leaves a single entry ungrouped while the reply is pending', async () => {
		expect(
			await rendered([user('u1'), assistant('a1', '', { pending: true }), tool('t1')], {
				streaming: true
			})
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[tool(t1:success) wait]',
			'  latest'
		]);
	});

	it('groups and windows activity on the streaming reply', async () => {
		expect(
			await rendered(
				[
					user('u1'),
					assistant('a1', 'earlier'),
					handoffTool('h0'),
					user('u2'),
					assistant('a2', 'working', { reasoning: thoughts('one') }),
					tool('t1', { afterSegment: 0 }),
					tool('t2', { afterSegment: 0 }),
					tool('t3', { afterSegment: 0 }),
					tool('t4', { afterSegment: 0, pending: true }),
					handoffTool('h1')
				],
				{ streaming: true }
			)
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[text(earlier) copy chip(Messaged kitty)]',
			'# u2',
			'  user(ask u2)',
			'  assistant<avatar>[group[think(one), tool(t2:success), tool(t3:success), tool!(t4:running), +1 more] text(working) chip(Messaged kitty) wait]',
			'  latest'
		]);
	});

	it('shows the waiting row for an empty streaming assistant', async () => {
		expect(
			await rendered([user('u1'), assistant('a1', '', { pending: true })], {
				streaming: true
			})
		).toEqual(['# u1', '  user(ask u1)', '  assistant<avatar>[wait]', '  latest']);
	});

	it('does not mark any assistant streaming after a trailing user message', async () => {
		expect(
			await rendered([user('u1'), assistant('a1'), user('u2')], { streaming: true })
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[text(reply a1) copy]',
			'# u2',
			'  user(ask u2)',
			'  latest'
		]);
	});

	it('keeps the last assistant streaming across a trailing status row', async () => {
		expect(
			await rendered([user('u1'), assistant('a1'), status('s1')], { streaming: true })
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[text(reply a1) wait]',
			'  status(note s1)',
			'  latest'
		]);
	});

	it('renders nothing for an empty thread', async () => {
		expect(await rendered([])).toEqual([]);
	});

	it('shows a placeholder slot before the first user message exists', async () => {
		expect(
			await rendered([], { awaitingFirstAssistant: true, firstTurnHandoffPending: true })
		).toEqual(['slot<avatar placeholder aria-hidden flight-hidden destination-hidden>[]']);
	});

	it('hides the slot destination during the flight', async () => {
		expect(
			await rendered([user('u1'), assistant('a1', '', { pending: true })], {
				streaming: true,
				awaitingFirstAssistant: true,
				firstTurnHandoffPending: true
			})
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  slot<avatar placeholder aria-hidden flight-hidden destination-hidden>[wait]',
			'  latest'
		]);
	});

	it('holds early content in the slot during the flight', async () => {
		expect(
			await rendered([user('u1'), assistant('a1', 'early'), assistant('a2', 'later')], {
				streaming: true,
				awaitingFirstAssistant: true,
				firstTurnHandoffPending: true
			})
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  slot<avatar flight-hidden destination-hidden>[text(early) copy]',
			'  latest'
		]);
	});

	it('keeps the slot while the first reply has no content', async () => {
		expect(
			await rendered([user('u1'), assistant('a1', '', { pending: true })], {
				streaming: true,
				awaitingFirstAssistant: true,
				firstTurnFlightDone: true
			})
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  slot<avatar placeholder aria-hidden>[wait]',
			'  latest'
		]);
	});

	it('keeps an idle slot when the first reply never arrives', async () => {
		expect(
			await rendered([user('u1'), assistant('a1', '  ')], {
				awaitingFirstAssistant: true,
				firstTurnFlightDone: true
			})
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  slot<avatar placeholder aria-hidden>[]',
			'  latest'
		]);
	});

	it('hands the first reply to the normal list once it has activity', async () => {
		expect(
			await rendered([user('u1'), assistant('a1', ''), tool('t1', { pending: true })], {
				streaming: true,
				awaitingFirstAssistant: true,
				firstTurnFlightDone: true
			})
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[group[tool!(t1:running)] wait]',
			'  latest'
		]);
	});

	it('releases the first-turn slot for a pinned-only reply', async () => {
		expect(
			await rendered([user('u1'), assistant('a1', ''), askTool('q1')], {
				streaming: true,
				awaitingFirstAssistant: true,
				firstTurnFlightDone: true
			})
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[tool(ask_user:running) wait]',
			'  latest'
		]);
	});

	it('releases the first-turn slot for a handoff-only reply', async () => {
		expect(
			await rendered([user('u1'), assistant('a1', ''), handoffTool('h1')], {
				streaming: true,
				awaitingFirstAssistant: true,
				firstTurnFlightDone: true
			})
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[chip(Messaged kitty) wait]',
			'  latest'
		]);
	});

	it('renders an orphan reply once when the first turn has no user message', async () => {
		expect(
			await rendered([assistant('a1')], {
				awaitingFirstAssistant: true,
				firstTurnFlightDone: true
			})
		).toEqual([
			'slot<avatar placeholder aria-hidden>[]',
			'# orphan:a1',
			'  assistant<avatar>[text(reply a1) copy]'
		]);
	});

	it('opens an artifact in the workspace panel when the shell hosts one', async () => {
		sessionStore.selectSession({ id: SESSION } as Session);
		const items = [user('u1'), assistant('a1'), artifactTool('p1')];
		const { queryByRole, getByRole, unmount } = await mount(items);
		const name = 'Open in workspace panel';
		expect(queryByRole('button', { name })).toBeNull();
		expect(getByRole('button', { name: 'Expand preview' })).toBeTruthy();

		const unregister = shellStore.registerWorkspacePanelHost();
		await settle();
		await fireEvent.click(getByRole('button', { name }));
		await settle();
		expect(shellStore.workspacePanelArtifacts).toMatchObject([
			{ title: 'Chart', html: '<p>Data</p>' }
		]);
		expect(getByRole('button', { name: 'Expand inline preview' })).toBeTruthy();

		// Transitions and manual choices apply while the preview is unmounted.
		await fireEvent.click(getByRole('button', { name: 'Expand inline preview' }));
		unmount();
		const again = await mount(items);
		expect(again.getByRole('button', { name: 'Collapse inline preview' })).toBeTruthy();
		again.unmount();
		shellStore.closeWorkspacePanel();
		await shellStore.openArtifactForSession(SESSION, { title: 'Chart', html: '<p>Data</p>' });
		const third = await mount(items);
		expect(third.getByRole('button', { name: 'Expand inline preview' })).toBeTruthy();
		shellStore.closeWorkspacePanel();
		await settle();
		expect(third.getByRole('button', { name: 'Collapse inline preview' })).toBeTruthy();

		unregister();
		shellStore.clearWorkspacePanelForSession(SESSION);
		sessionStore.selectSession(null);
	});

	it('renders artifact previews between the response and pinned cards', async () => {
		expect(
			await rendered([
				user('u1'),
				assistant('a1'),
				jobTool('j1'),
				artifactTool('p1'),
				tool('t1'),
				assistant('a2', ''),
				artifactTool('p2')
			])
		).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[group[tool(t1:success)] text(reply a1) preview(Chart) tool(propose_job:success=job j1) copy]',
			'  assistant+<gutter>[preview(Chart)]',
			'  latest'
		]);
	});

	it('collapses settled activity and opens tool-only activity by default', async () => {
		const { container } = await mount([
			user('u1'),
			assistant('a1'),
			tool('t1'),
			assistant('a2', ''),
			tool('t2')
		]);
		expect(outline(container)).toEqual([
			'# u1',
			'  user(ask u1)',
			'  assistant<avatar>[group[t1:success] text(reply a1) copy]',
			'  assistant+<gutter>[group[tool(t2:success)]]',
			'  latest'
		]);
	});

	it('updates rows in place while a reply streams', async () => {
		const first = [user('u1'), assistant('a1'), tool('t1')];
		const { container } = await mount(
			[...first, user('u2'), assistant('a2', '', { pending: true })],
			{ streaming: true }
		);
		const settled = container.querySelector('[data-turn-id="u1"] .assistant-row');
		await fireEvent.click(container.querySelector('.activity-group-toggle')!);
		const live = container.querySelector('[data-turn-id="u2"] .assistant-row');
		const tail = () => outline(container).slice(5);
		expect(tail()).toEqual(['  assistant<avatar>[wait]', '  latest']);

		show(
			[
				...first,
				user('u2'),
				assistant('a2', '', { pending: true }),
				tool('t2', { pending: true })
			],
			true
		);
		await settle();
		expect(tail()).toEqual(['  assistant<avatar>[tool!(t2:running) wait]', '  latest']);

		show([...first, user('u2'), assistant('a2', 'par'), tool('t2')], true);
		await settle();
		expect(tail()).toEqual([
			'  assistant<avatar>[group[tool(t2:success)] text(par) wait]',
			'  latest'
		]);

		show([...first, user('u2'), assistant('a2', 'partial'), tool('t2')], true);
		await settle();
		await waitFor(
			() =>
				expect(tail()).toEqual([
					'  assistant<avatar>[group[tool(t2:success)] text(partial) wait]',
					'  latest'
				]),
			{ timeout: 5000 }
		);
		expect(container.querySelector('[data-turn-id="u2"] .assistant-row')).toBe(live);

		show([...first, user('u2'), assistant('a2', 'partial'), tool('t2')]);
		await settle();
		expect(live!.querySelector('.activity-group-toggle')?.getAttribute('aria-expanded')).toBe(
			'false'
		);
		expect(tail()[0]).toMatch(/text\(partial\) copy\]$/);
		expect(container.querySelector('[data-turn-id="u1"] .assistant-row')).toBe(settled);
		expect(outline(container)[2]).toBe(
			'  assistant<avatar>[group[tool(t1:success)] text(reply a1) copy]'
		);
	});

	it('moves the first reply from the flight slot into the list', async () => {
		const items = [user('u1'), assistant('a1', 'hello')];
		const view = await mount(items, {
			streaming: true,
			awaitingFirstAssistant: true,
			firstTurnHandoffPending: true
		});
		expect(outline(view.container)[2]).toBe(
			'  slot<avatar flight-hidden destination-hidden>[text(hello) wait]'
		);
		await view.rerender({
			sessionId: SESSION,
			awaitingFirstAssistant: true,
			firstTurnHandoffPending: false,
			firstTurnFlightDone: true
		});
		await settle();
		expect(outline(view.container)[2]).toBe('  assistant<avatar>[text(hello) wait]');
	});
});
