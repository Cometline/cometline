<script lang="ts">
	import { assistantThinkingWait } from '#lib/features/chat/thread-format.js';
	import type { AssistantStackContext } from '#lib/features/chat/assistant-stack-props.js';
	import { assistantStackBindings } from '#lib/features/chat/assistant-stack-props.js';
	import AssistantStack from '#lib/features/chat/components/AssistantStack.svelte';
	import AssistantThinkingWait from '#lib/features/chat/components/AssistantThinkingWait.svelte';
	import ThreadAvatar from '#lib/features/chat/components/ThreadAvatar.svelte';
	import { DEFAULT_FACE_EXPRESSION } from '#lib/personas/face-action.js';
	import type { ChatItem } from '#lib/stores/chat.svelte.js';
	import type { FaceExpressionId } from '#lib/personas/face-token.js';

	type AssistantItem = Extract<ChatItem, { type: 'assistant' }>;

	let {
		avatarSrc,
		avatarSrcset,
		avatarToken = '',
		seed = '',
		expression = DEFAULT_FACE_EXPRESSION,
		firstTurnHandoffPending,
		firstAssistantItem,
		sessionStreaming,
		stackContext,
		showAssistantRow,
		showActivitySpinner,
		flightPlaceholder = false,
		ariaHidden = false
	}: {
		avatarSrc: string;
		avatarSrcset?: string;
		avatarToken?: string;
		seed?: string;
		expression?: FaceExpressionId;
		firstTurnHandoffPending: boolean;
		firstAssistantItem: AssistantItem | undefined;
		sessionStreaming: boolean;
		stackContext: AssistantStackContext;
		showAssistantRow: (item: AssistantItem) => boolean;
		showActivitySpinner: (item: AssistantItem) => boolean;
		flightPlaceholder?: boolean;
		ariaHidden?: boolean;
	} = $props();

	const hideDestination = $derived(firstTurnHandoffPending);
</script>

<div
	class={['row assistant-row', { 'flight-placeholder': flightPlaceholder }]}
	aria-hidden={ariaHidden || undefined}
>
	<ThreadAvatar
		variant="avatar"
		{avatarSrc}
		{avatarSrcset}
		{avatarToken}
		{seed}
		{expression}
		active={sessionStreaming}
		flightHidden={firstTurnHandoffPending}
		flightTarget="avatar"
	/>
	{#if firstAssistantItem && showAssistantRow(firstAssistantItem)}
		<div class={['assistant-column', { 'first-turn-destination-hidden': hideDestination }]}>
			<AssistantStack
				{...assistantStackBindings(
					stackContext,
					firstAssistantItem,
					showActivitySpinner(firstAssistantItem)
				)}
			/>
		</div>
	{:else if sessionStreaming}
		<div class={['assistant-stack', { 'first-turn-destination-hidden': hideDestination }]}>
			<AssistantThinkingWait
				label={assistantThinkingWait(undefined, stackContext.now).label}
				detail={assistantThinkingWait(undefined, stackContext.now).detail}
				color={stackContext.heroGlowColor}
				phase={firstAssistantItem?.activityPhase}
			/>
		</div>
	{:else}
		<div
			class={['assistant-stack', { 'first-turn-destination-hidden': hideDestination }]}
		></div>
	{/if}
</div>

<style>
	.row {
		display: flex;
		width: 100%;
		gap: var(--chat-row-gap);
	}

	.assistant-row {
		justify-content: flex-start;
		align-items: flex-start;
	}

	.assistant-column {
		min-width: 0;
		flex: 1 1 0;
	}

	.flight-placeholder {
		pointer-events: none;
	}

	.flight-placeholder :global(.assistant-stack) {
		min-height: 1px;
	}

	.first-turn-destination-hidden {
		visibility: hidden;
	}
</style>
