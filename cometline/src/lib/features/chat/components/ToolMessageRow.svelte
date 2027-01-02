<script lang="ts">
	import ToolFoldPanel from '#lib/features/chat/components/ToolFoldPanel.svelte';
	import ThreadAvatar from '#lib/features/chat/components/ThreadAvatar.svelte';
	import ThreadRow from '#lib/features/chat/components/ThreadRow.svelte';
	import type { AssistantStackFoldController } from '#lib/features/chat/assistant-stack-props.js';
	import type { ChatItem } from '#lib/stores/chat.svelte.js';
	import type { ChatTurnPayload } from '#lib/actions/start-chat.js';
	import type { JobResource } from '#lib/client/cometmind.js';

	let {
		item,
		continuationRow,
		avatarSrc,
		sessionId,
		toolFoldLabel,
		fold,
		onNotifyAgent,
		onStartJob
	}: {
		item: Extract<ChatItem, { type: 'tool' }>;
		continuationRow: boolean;
		avatarSrc: string;
		sessionId: string;
		toolFoldLabel: (tool: Extract<ChatItem, { type: 'tool' }>) => string;
		fold: AssistantStackFoldController;
		onNotifyAgent?: (payload: ChatTurnPayload) => void | Promise<void>;
		onStartJob?: (job: JobResource) => void | Promise<void>;
	} = $props();
</script>

<ThreadRow variant="assistant" class="tool-row" {continuationRow}>
	<ThreadAvatar variant="gutter" {avatarSrc} />
	<div class="tool-stack">
		<ToolFoldPanel
			{item}
			label={toolFoldLabel(item)}
			expanded={fold.toolOutputExpanded(item)}
			onToggle={() => fold.toggleToolOutput(item.id)}
			{sessionId}
			{onNotifyAgent}
			{onStartJob}
		/>
	</div>
</ThreadRow>

<style>
	:global(.tool-row.continuation-row) {
		margin-top: -16px;
	}

	.tool-stack {
		min-width: 0;
		flex: 1 1 0;
	}
</style>
