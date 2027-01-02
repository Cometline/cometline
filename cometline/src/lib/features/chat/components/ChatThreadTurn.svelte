<script lang="ts">
	import type { Action } from 'svelte/action';
	import { usageText } from '#lib/features/chat/thread-format.js';
	import type { AssistantStackContext } from '#lib/features/chat/assistant-stack-props.js';
	import type { LayoutTurn } from '#lib/features/chat/thread-layout.js';
	import type { VisibleTurnEntry } from '#lib/features/chat/thread-virtual.svelte.js';
	import FirstTurnAssistantSlot from '#lib/features/chat/components/FirstTurnAssistantSlot.svelte';
	import UserMessageRow from '#lib/features/chat/components/UserMessageRow.svelte';
	import MemoryEventRow from '#lib/features/chat/components/MemoryEventRow.svelte';
	import AssistantMessageRow from '#lib/features/chat/components/AssistantMessageRow.svelte';
	import ToolMessageRow from '#lib/features/chat/components/ToolMessageRow.svelte';
	import SubagentMessageRow from '#lib/features/chat/components/SubagentMessageRow.svelte';
	import ErrorEventRow from '#lib/features/chat/components/ErrorEventRow.svelte';
	import HandoffReplyCard from '#lib/features/chat/components/HandoffReplyCard.svelte';
	import { DEFAULT_FACE_EXPRESSION } from '#lib/personas/face-action.js';
	import type { FaceExpressionId } from '#lib/personas/face-token.js';

	let {
		entry,
		turn,
		avatarSrc = '',
		avatarToken = '',
		seed = '',
		expression = DEFAULT_FACE_EXPRESSION,
		stackContext,
		memoryCycleTick,
		activePinnedUserId,
		activeTurnMinHeight,
		measureTurnHeight,
		onTurnMeasured
	}: {
		entry: VisibleTurnEntry;
		turn: LayoutTurn;
		avatarSrc?: string;
		avatarToken?: string;
		seed?: string;
		expression?: FaceExpressionId;
		stackContext: AssistantStackContext;
		memoryCycleTick: number;
		activePinnedUserId: string | null;
		activeTurnMinHeight: number;
		measureTurnHeight: Action<
			HTMLElement,
			{ id: string; onMeasure: (id: string, height: number) => void }
		>;
		onTurnMeasured: (id: string, height: number) => void;
	} = $props();

	const isActiveTurn = $derived(activePinnedUserId === turn.id);
</script>

<div
	class={['thread-turn', { 'thread-turn-active': isActiveTurn }]}
	data-turn-id={turn.id}
	style:top="{entry.offset}px"
	style:min-height={isActiveTurn ? `${activeTurnMinHeight}px` : undefined}
	use:measureTurnHeight={{ id: turn.id, onMeasure: onTurnMeasured }}
>
	{#if turn.user}
		<UserMessageRow
			item={turn.user}
			{avatarSrc}
			copiedId={stackContext.copiedId}
			onCopyMessage={stackContext.onCopyMessage}
			flyOnReveal={turn.followUp}
		/>
		{#if turn.slot}
			<FirstTurnAssistantSlot
				slot={turn.slot}
				{avatarSrc}
				{avatarToken}
				{seed}
				{expression}
				{stackContext}
			/>
		{/if}
	{/if}
	{#each turn.rows as row (row.id)}
		{#if row.kind === 'assistant'}
			{#if row.visible}
				<AssistantMessageRow
					{row}
					{avatarSrc}
					{avatarToken}
					{seed}
					{expression}
					{stackContext}
					deferMarkdown={entry.skipHydrationMarkdown && !row.assistant.streaming}
				/>
			{/if}
		{:else if row.kind === 'handoff'}
			<div class="handoff-row">
				<HandoffReplyCard handoff={row.reply} />
			</div>
		{:else if row.item.type === 'tool'}
			<ToolMessageRow
				item={row.item}
				continuationRow={row.continuation}
				{avatarSrc}
				sessionId={stackContext.sessionId}
				toolFoldLabel={stackContext.toolFoldLabel}
				fold={stackContext.fold}
				onNotifyAgent={stackContext.onNotifyAgent}
				onStartJob={stackContext.onStartJob}
			/>
		{:else if row.item.type === 'subagent'}
			<SubagentMessageRow
				item={row.item}
				continuationRow={row.continuation}
				{avatarSrc}
				fold={stackContext.fold}
			/>
		{:else if row.item.type === 'memory'}
			<MemoryEventRow item={row.item} {memoryCycleTick} />
		{:else if row.item.type === 'status'}
			<div class="status">{usageText(row.item)}</div>
		{:else if row.item.type === 'error'}
			<ErrorEventRow item={row.item} />
		{/if}
	{/each}
	{#if turn.latest}
		<div class="thread-latest-sentinel" data-thread-latest-sentinel aria-hidden="true"></div>
	{/if}
</div>

<style>
	.thread-turn {
		position: absolute;
		left: 0;
		right: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-14);
		overflow-anchor: none;
		content-visibility: auto;
		contain-intrinsic-block-size: auto 500px;
	}

	.thread-turn-active :global(.user-row) {
		scroll-margin-top: var(--thread-user-pin-offset-followup);
		overflow-anchor: none;
	}

	.thread-latest-sentinel {
		width: 1px;
		height: 1px;
		pointer-events: none;
	}

	.handoff-row {
		align-self: center;
	}

	.status {
		align-self: center;
		display: inline-flex;
		align-items: center;
		gap: var(--space-7);
		padding: var(--space-6) var(--space-10);
		border-radius: var(--radius-pill);
		background: var(--surface-alpha-74);
		border: 1px solid var(--border-soft);
		font-size: 12px;
		color: var(--text-muted);
	}
</style>
