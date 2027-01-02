<script lang="ts">
	import { mockChatTurnContext } from '#lib/features/chat/chat-turn-context.test-helper.js';
	import { setChatTurnContext } from '#lib/features/chat/chat-turn-context.js';
	import TimelineEntryRow from './TimelineEntryRow.svelte';
	import type { TimelineEntry } from '#lib/features/chat/thread-layout.js';

	let { entry }: { entry: TimelineEntry } = $props();

	const baseCtx = mockChatTurnContext();
	setChatTurnContext({
		...baseCtx,
		fold: {
			...baseCtx.fold,
			thinkingExpanded: () => true
		}
	});
</script>

<TimelineEntryRow {entry} assistantId="asst-1" />
