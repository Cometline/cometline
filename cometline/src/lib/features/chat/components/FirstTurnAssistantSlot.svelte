<script lang="ts">
	import { assistantThinkingWait } from '#lib/features/chat/thread-format.js';
	import type { AssistantStackContext } from '#lib/features/chat/assistant-stack-props.js';
	import type { FirstTurnSlot } from '#lib/features/chat/thread-layout.js';
	import AssistantStack from '#lib/features/chat/components/AssistantStack.svelte';
	import AssistantThinkingWait from '#lib/features/chat/components/AssistantThinkingWait.svelte';
	import ThreadAvatar from '#lib/features/chat/components/ThreadAvatar.svelte';
	import { DEFAULT_FACE_EXPRESSION } from '#lib/personas/face-action.js';
	import type { FaceExpressionId } from '#lib/personas/face-token.js';

	let {
		slot,
		avatarSrc,
		avatarToken = '',
		seed = '',
		expression = DEFAULT_FACE_EXPRESSION,
		stackContext
	}: {
		slot: FirstTurnSlot;
		avatarSrc: string;
		avatarToken?: string;
		seed?: string;
		expression?: FaceExpressionId;
		stackContext: AssistantStackContext;
	} = $props();

	const wait = $derived(assistantThinkingWait(undefined, stackContext.now));
</script>

<div
	class={['row assistant-row', { 'flight-placeholder': slot.placeholder }]}
	aria-hidden={slot.placeholder || undefined}
>
	<ThreadAvatar
		variant="avatar"
		{avatarSrc}
		{avatarToken}
		{seed}
		{expression}
		active={slot.streaming}
		flightHidden={slot.hidden}
		flightTarget="avatar"
	/>
	{#if slot.assistant}
		<div class={['assistant-column', { 'first-turn-destination-hidden': slot.hidden }]}>
			<AssistantStack layout={slot.assistant} context={stackContext} />
		</div>
	{:else if slot.streaming}
		<div class={['assistant-stack', { 'first-turn-destination-hidden': slot.hidden }]}>
			<AssistantThinkingWait
				label={wait.label}
				detail={wait.detail}
				color={stackContext.heroGlowColor}
			/>
		</div>
	{:else}
		<div class={['assistant-stack', { 'first-turn-destination-hidden': slot.hidden }]}></div>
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
