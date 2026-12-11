<script lang="ts">
	import { ChevronDown } from '@lucide/svelte';
	import { parseTodos, type TodoItem } from '#lib/features/chat/parse-ask-user.js';
	import { chatStore } from '#lib/stores/chat.svelte.js';

	let { compact = false }: { compact?: boolean } = $props();
	let open = $state(false);

	let todos = $derived.by(() => {
		const latest = [...chatStore.items]
			.reverse()
			.find(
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
	let finished = $derived(todos.length > 0 && done === todos.length);
	let current = $derived(
		todos.find((todo) => todo.status === 'in_progress') ??
			todos.find((todo) => todo.status === 'pending')
	);
</script>

{#if todos.length > 0 && !finished}
	<div class="todo-rail">
		<button
			type="button"
			class="todo-toggle"
			aria-expanded={open}
			title={current?.content ?? 'Todo'}
			onclick={() => (open = !open)}
		>
			<span class="count">{done}/{todos.length}</span>
			{#if !compact}<span class="current">{current?.content ?? 'Todo'}</span>{/if}
			<ChevronDown size={13} class={open ? 'open' : ''} />
		</button>
		{#if open}
			<ul>
				{#each todos as todo (todo.id)}
					<li
						class:done={todo.status === 'completed'}
						class:active={todo.status === 'in_progress'}
					>
						<span class="mark"
							>{todo.status === 'completed'
								? '✓'
								: todo.status === 'in_progress'
									? '–'
									: '○'}</span
						>
						<span>{todo.content}</span>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
{/if}

<style>
	.todo-rail {
		position: relative;
		min-width: 0;
		max-width: min(220px, 42vw);
		margin-left: 4px;
		-webkit-app-region: no-drag;
	}

	.todo-toggle {
		display: flex;
		align-items: center;
		gap: 6px;
		height: 26px;
		max-width: 220px;
		padding: 0 8px;
		border: none;
		border-radius: 6px;
		background: transparent;
		color: var(--text-muted);
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}

	.todo-toggle:hover {
		background: rgba(0, 0, 0, 0.04);
		color: var(--text-main);
	}

	.count {
		flex: 0 0 auto;
		font-variant-numeric: tabular-nums;
		font-weight: 600;
	}

	.current {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	ul {
		position: absolute;
		top: calc(100% + 6px);
		left: 0;
		z-index: 50;
		width: min(280px, 70vw);
		max-width: 100%;
		margin: 0;
		padding: 6px;
		list-style: none;
		border: 1px solid var(--border-soft);
		border-radius: 8px;
		background: var(--panel-bg);
		box-shadow: var(--shadow-card);
	}

	li {
		display: flex;
		gap: 8px;
		min-width: 0;
		padding: 5px 6px;
		border-radius: 6px;
		color: var(--text-muted);
		font-size: 12px;
		line-height: 1.35;
	}

	li span:last-child {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	li.active {
		background: rgba(15, 23, 42, 0.03);
		color: var(--text-main);
	}

	li.done {
		color: var(--text-soft);
	}

	.mark {
		flex: 0 0 auto;
		width: 0.8rem;
		color: var(--text-soft);
	}

	:global(.todo-toggle .open) {
		transform: rotate(180deg);
	}
</style>
