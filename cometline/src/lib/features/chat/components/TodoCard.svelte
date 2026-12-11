<script lang="ts">
	import type { TodoItem } from '#lib/features/chat/parse-ask-user.js';

	let { todos }: { todos: TodoItem[] } = $props();
</script>

<ol class="todo-card">
	{#each todos as todo (todo.id)}
		<li
			class="todo"
			class:done={todo.status === 'completed'}
			class:active={todo.status === 'in_progress'}
		>
			<span class="mark" aria-hidden="true">
				{todo.status === 'completed' ? '✓' : todo.status === 'in_progress' ? '–' : '○'}
			</span>
			<span>{todo.content}</span>
		</li>
	{/each}
</ol>

<style>
	.todo-card {
		margin: 0;
		padding: 8px 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.todo {
		display: flex;
		gap: 8px;
		align-items: baseline;
		color: var(--text-main);
		font-size: 13px;
		line-height: 1.45;
	}

	.todo.done {
		color: var(--text-muted);
	}

	.mark {
		flex: 0 0 auto;
		width: 1rem;
		color: var(--text-soft);
		font-variant-numeric: tabular-nums;
	}

	.todo.active .mark {
		color: var(--text-main);
	}
</style>
