<script lang="ts">
	import AssistantStack from '#lib/features/chat/components/AssistantStack.svelte';
	import ThreadAvatar from '#lib/features/chat/components/ThreadAvatar.svelte';
	import ThreadRow from '#lib/features/chat/components/ThreadRow.svelte';
	import type { AssistantStackContext } from '#lib/features/chat/assistant-stack-props.js';
	import type { AssistantRow } from '#lib/features/chat/thread-layout.js';
	import { DEFAULT_FACE_EXPRESSION } from '#lib/personas/face-action.js';
	import type { FaceExpressionId } from '#lib/personas/face-token.js';

	let {
		row,
		avatarSrc,
		avatarToken = '',
		seed = '',
		expression = DEFAULT_FACE_EXPRESSION,
		stackContext,
		deferMarkdown = false
	}: {
		row: AssistantRow;
		avatarSrc: string;
		avatarToken?: string;
		seed?: string;
		expression?: FaceExpressionId;
		stackContext: AssistantStackContext;
		deferMarkdown?: boolean;
	} = $props();
</script>

<ThreadRow variant="assistant" continuationRow={row.continuation}>
	{#if !row.continuation}
		<ThreadAvatar
			variant="avatar"
			{avatarSrc}
			{avatarToken}
			{seed}
			active={row.avatarActive}
			{expression}
		/>
	{:else}
		<ThreadAvatar variant="gutter" {avatarSrc} />
	{/if}
	<div class="assistant-column">
		<AssistantStack layout={row.assistant} context={stackContext} {deferMarkdown} />
	</div>
</ThreadRow>

<style>
	.assistant-column {
		min-width: 0;
		flex: 1 1 0;
	}
</style>
