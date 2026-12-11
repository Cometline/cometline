<script lang="ts">
	import { parseTodos, type TodoItem } from '#lib/features/chat/parse-ask-user.js';
	import type { ChatItem } from '#lib/stores/chat.svelte.js';

	let { items }: { items: readonly ChatItem[] } = $props();
	let open = $state(false);

	let todos = $derived.by(() => {
		const latest = [...items].reverse().find(
			(item) =>
				item.type === 'tool' &&
				item.toolName === 'update_todos' &&
				!item.pending &&
				!item.error
		);
		if (!latest || latest.type !== 'tool') return [] as TodoItem[];
		return parseTodos(typeof latest.output === 'string' ? latest.output : '');
	});

	let done = $derived(todos.filter((todo) => todo.status === 'completed').length);
	let current = $derived(todos.find((todo) => todo.status === 'in_progress'));
</script>

{#if todos.length > 0}
	<div class="todo-rail">
		<button type="button" class="todo-toggle" aria-expanded={open} onclick={() => (open = !open)}>
			<span>{done}/{todos.length}</span>
			<span class="current">{current?.content ?? 'Todo'}</span>
		</button>
		{#if open}
			<ol>
				{#each todos as todo (todo.id)}
					<li class:done={todo.status === 'completed'} class:active={todo.status === 'in_progress'}>
						{todo.content}
					</li>
				{/each}
			</ol>
		{/if}
	</div>
{/if}

<style>
	.todo-rail {
		position: absolute;
		top: 8px;
		left: 12px;
		z-index: 4;
		width: min(280px, 40%);
		border: 1px solid var(--border-soft);
		border-radius: 10px;
		background: var(--panel-bg);
		box-shadow: var(--shadow-card);
	}

	.todo-toggle {
		display: flex;
		gap: 8px;
		width: 100%;
		padding: 7px 10px;
		border: 0;
		background: transparent;
		color: var(--text-main);
		text-align: left;
		cursor: pointer;
	}

	.current {
		min-width: 0;
		overflow: hidden;
		color: var(--text-muted);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	ol {
		margin: 0;
		padding: 0 10px 8px 28px;
		color: var(--text-main);
		font-size: 12px;
	}

	li.done {
		color: var(--text-muted);
	}

	li.active {
		color: var(--text-main);
	}
</style>
