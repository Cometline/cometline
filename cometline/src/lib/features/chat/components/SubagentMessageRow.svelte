<script lang="ts">
	import SubagentPanel from '#lib/features/chat/components/SubagentPanel.svelte';
	import ThreadAvatar from '#lib/features/chat/components/ThreadAvatar.svelte';
	import ThreadRow from '#lib/features/chat/components/ThreadRow.svelte';
	import type { AssistantStackFoldController } from '#lib/features/chat/assistant-stack-props.js';
	import type { ChatItem } from '#lib/stores/chat.svelte.js';

	let {
		item,
		continuationRow,
		avatarSrc,
		fold
	}: {
		item: Extract<ChatItem, { type: 'subagent' }>;
		continuationRow: boolean;
		avatarSrc: string;
		fold: AssistantStackFoldController;
	} = $props();
</script>

<ThreadRow variant="assistant" class="subagent-row" {continuationRow}>
	<ThreadAvatar variant="gutter" {avatarSrc} />
	<div class="subagent-stack">
		<SubagentPanel
			{item}
			expanded={fold.subagentExpanded(item.id)}
			onToggle={() => fold.toggleSubagent(item.id)}
		/>
	</div>
</ThreadRow>

<style>
	:global(.subagent-row.continuation-row) {
		margin-top: -16px;
	}

	.subagent-stack {
		min-width: 0;
		flex: 1 1 0;
	}
</style>
