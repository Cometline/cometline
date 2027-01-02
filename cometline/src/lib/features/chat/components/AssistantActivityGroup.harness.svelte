<script lang="ts">
	import { mockChatTurnContext } from '#lib/features/chat/chat-turn-context.test-helper.js';
	import { setChatTurnContext } from '#lib/features/chat/chat-turn-context.js';
	import AssistantActivityGroup from './AssistantActivityGroup.svelte';
	import type { TimelineEntry } from '#lib/features/chat/thread-layout.js';

	let {
		timeline,
		parentExpanded = false,
		onToggleParent = () => {}
	}: {
		timeline: TimelineEntry[];
		parentExpanded?: boolean;
		onToggleParent?: () => void;
	} = $props();

	setChatTurnContext(mockChatTurnContext());
</script>

<AssistantActivityGroup
	assistantId="asst-1"
	{timeline}
	{parentExpanded}
	{onToggleParent}
	showThinkingSpinner={false}
/>
