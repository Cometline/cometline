<script lang="ts">
	import AskUserCard from '#lib/features/chat/components/AskUserCard.svelte';
	import { parseAskUser, type AskUserRequest } from '#lib/features/chat/parse-ask-user.js';
	import type { ChatItem } from '#lib/stores/chat.svelte.js';

	let {
		items,
		sessionId
	}: {
		items: readonly ChatItem[];
		sessionId: string;
	} = $props();

	let request = $state<AskUserRequest | null>(null);

	$effect(() => {
		const pending = [...items].reverse().find(
			(item) => item.type === 'tool' && item.toolName === 'ask_user' && item.pending && !item.error
		);
		request = pending && pending.type === 'tool' ? parseAskUser(pending.input, pending.id) : null;
	});

</script>

{#if request}
	<div class="ask-dock">
		<AskUserCard {request} {sessionId} />
	</div>
{/if}

<style>
	.ask-dock {
		margin: 0 auto 10px;
		width: min(720px, 100%);
		padding: 12px 14px;
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-card);
		background: var(--panel-bg);
		box-shadow: var(--shadow-card);
	}
</style>
