<script lang="ts">
	import AskUserCard from '#lib/features/chat/components/AskUserCard.svelte';
	import { parseAskUser, type AskUserRequest } from '#lib/features/chat/parse-ask-user.js';
	import { playAskUserSound } from '#lib/sound/response-complete.js';
	import { chatStore } from '#lib/stores/chat.svelte.js';
	import { settingsStore } from '#lib/stores/settings.svelte.js';

	let { sessionId = '' }: { sessionId?: string } = $props();

	let request = $state<AskUserRequest | null>(null);
	let playedRequestId = '';

	$effect(() => {
		const pending = [...chatStore.items]
			.reverse()
			.find(
				(item) =>
					item.type === 'tool' &&
					item.toolName === 'ask_user' &&
					item.pending &&
					!item.error
			);
		const next =
			pending && pending.type === 'tool' ? parseAskUser(pending.input, pending.id) : null;
		if (next && next.id !== playedRequestId) {
			playedRequestId = next.id;
			playAskUserSound(settingsStore.settings.appearance.responseCompleteSound);
		}
		if (!next) playedRequestId = '';
		request = next;
	});
</script>

{#if request}
	<div class="ask-dock">
		<AskUserCard {request} {sessionId} />
	</div>
{/if}

<style>
	.ask-dock {
		display: flex;
		width: 100%;
		max-height: min(52vh, 420px);
		padding: var(--space-10) var(--space-12);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-card);
		background: var(--panel-bg);
		box-shadow: var(--shadow-card);
		box-sizing: border-box;
	}
</style>
