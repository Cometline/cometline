<script lang="ts">
	import { page } from '$app/state';
	import ChatView from '#lib/features/chat/components/ChatView.svelte';
	import { shellStore } from '#lib/stores/shell.svelte.js';

	let sessionId = $derived(page.params.id);
</script>

{#if sessionId}
	<div class="session-view">
		<ChatView {sessionId} bootMessage={shellStore.bootMessage} />
	</div>
{/if}

<style>
	.session-view {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
		width: 100%;
	}
</style>
