<script lang="ts">
	import { onDestroy } from 'svelte';
	import { fade } from 'svelte/transition';
	import { chatStore, type ChatItem } from '#lib/stores/chat.svelte.js';
	import { settingsStore } from '#lib/stores/settings.svelte.js';
	import { toolFoldLabel as formatToolFoldLabel } from '#lib/features/chat/thread-format.js';
	import type {
		ArtifactFoldController,
		AssistantStackContext
	} from '#lib/features/chat/assistant-stack-props.js';
	import FirstTurnAssistantSlot from '#lib/features/chat/components/FirstTurnAssistantSlot.svelte';
	import ChatThreadTurn from '#lib/features/chat/components/ChatThreadTurn.svelte';
	import JumpToBottom from '#lib/features/chat/components/JumpToBottom.svelte';
	import { layoutThread, type ThreadLayout } from '#lib/features/chat/thread-layout.js';
	import { createFoldController } from '#lib/features/chat/thread-fold.svelte.js';
	import { createThreadScroll } from '#lib/features/chat/thread-scroll.svelte.js';
	import { createThreadVirtual } from '#lib/features/chat/thread-virtual.svelte.js';
	import { createThreadClocks } from '#lib/features/chat/thread-clocks.svelte.js';
	import { groupThreadItemsIntoTurns } from '#lib/features/chat/thread-turns.js';
	import type { ChatTurnPayload } from '#lib/types.js';
	import type { JobResource } from '#lib/client/cometmind.js';
	import { personaRoster } from '#lib/personas/roster.svelte.js';
	import { faceExpressionForTurn } from '#lib/personas/face-action.js';
	import SessionFindBar from '#lib/features/chat/components/SessionFindBar.svelte';
	import { createSessionFindController } from '#lib/features/chat/session-find.svelte.js';
	import { shellStore } from '#lib/stores/shell.svelte.js';

	const TRANSCRIPT_IN = { duration: 140 };

	let {
		sessionId,
		awaitingFirstAssistant = false,
		firstTurnFlightDone = false,
		firstTurnHandoffPending = false,
		onNotifyAgent,
		onStartJob
	}: {
		sessionId: string;
		awaitingFirstAssistant?: boolean;
		firstTurnFlightDone?: boolean;
		firstTurnHandoffPending?: boolean;
		onNotifyAgent?: (payload: ChatTurnPayload) => void | Promise<void>;
		onStartJob?: (job: JobResource) => void | Promise<void>;
	} = $props();

	let resolvedPersona = $derived(personaRoster.current);
	let avatarSrc = $derived(resolvedPersona.avatarSrc);
	let avatarToken = $derived(resolvedPersona.avatarToken);

	let isSessionSynced = $derived(chatStore.sessionID === sessionId);
	let sessionStreaming = $derived(chatStore.isStreamingFor(sessionId));

	let snapshotItems = $state.raw<ChatItem[]>([]);

	$effect(() => {
		if (chatStore.sessionID !== sessionId) return;
		snapshotItems = chatStore.items;
	});

	let scrollerEl = $state<HTMLDivElement | undefined>(undefined);
	let threadItems = $derived(isSessionSynced ? chatStore.items : snapshotItems);
	let threadTurns = $derived(groupThreadItemsIntoTurns(threadItems));
	let searchableItemCount = $derived(
		threadItems.filter(
			(item) => (item.type === 'user' || item.type === 'assistant') && item.text.trim()
		).length
	);

	const sessionFind = createSessionFindController({
		getRoot: () => scrollerEl ?? null,
		getTurns: () => threadTurns,
		getSessionId: () => sessionId,
		getIsSessionSynced: () => isSessionSynced,
		getFindRequestId: () => shellStore.sessionFindRequestId,
		getSearchableItemCount: () => searchableItemCount
	});

	let previousLayout: ThreadLayout | null = null;
	let layout = $derived.by(() => {
		previousLayout = layoutThread(
			threadItems,
			{
				sessionStreaming,
				awaitingFirstAssistant,
				firstTurnFlightDone,
				firstTurnHandoffPending
			},
			previousLayout
		);
		return previousLayout;
	});
	let streamingAssistantId = $derived(layout.streamingAssistantId);

	const fold = createFoldController({
		getSessionId: () => sessionId,
		getIsSessionSynced: () => isSessionSynced,
		getItems: () => snapshotItems
	});

	let firstUserId = $derived(layout.firstUserId);
	let lastUserId = $derived(layout.lastUserId);
	let userMessageCount = $derived(layout.userMessageCount);
	let hasStandaloneMemory = $derived(layout.hasStandaloneMemory);

	function sessionHasCachedTranscript(targetSessionId: string) {
		if (chatStore.sessionID === targetSessionId && chatStore.items.length > 0) return true;
		if (
			chatStore.isStreamingFor(targetSessionId) ||
			chatStore.hasInFlightTurn(targetSessionId)
		) {
			return true;
		}
		return chatStore.getCachedItemCount(targetSessionId) > 0;
	}

	const scrollTopSink = {
		handler: (_top: number) => {}
	};

	const scroll = createThreadScroll({
		getSessionId: () => sessionId,
		getIsSessionSynced: () => isSessionSynced,
		getThreadItems: () => threadItems,
		getSessionStreaming: () => sessionStreaming,
		getLastUserId: () => lastUserId,
		getUserMessageCount: () => userMessageCount,
		getItems: () => threadItems,
		getIsLoading: () => chatStore.isLoading,
		sessionHasCachedTranscript,
		getScroller: () => scrollerEl,
		getHasMoreHistory: () => chatStore.hasMoreHistory,
		getIsLoadingOlder: () => chatStore.isLoadingOlder,
		loadOlderTranscript: (id) => chatStore.loadOlderTranscript(id),
		onScrollTopChange: (top) => scrollTopSink.handler(top)
	});

	const virtual = createThreadVirtual({
		getSessionEpoch: () => scroll.sessionEpoch,
		getThreadTurns: () => threadTurns,
		getScroller: () => scrollerEl,
		getViewportHeight: () => scroll.viewportHeight,
		getActivePinnedUserId: () => scroll.activePinnedUserId,
		getActiveTurnMinHeight: () => scroll.activeTurnMinHeight,
		getLastUserId: () => lastUserId,
		getIsInitialTranscriptPaint: () => scroll.isInitialTranscriptPaint,
		getFindOpen: () => sessionFind.open,
		getFindActiveTurnIndex: () => sessionFind.activeTurnIndex,
		getFindJumpKey: () => `${sessionFind.query}:${sessionFind.activeIndex}`
	});
	scrollTopSink.handler = (top) => virtual.setScrollTop(top);

	onDestroy(() => sessionFind.closeFind({ restoreFocus: false }));

	const clocks = createThreadClocks({
		getThreadItems: () => threadItems,
		getSessionStreaming: () => sessionStreaming,
		getStreamingAssistantId: () => streamingAssistantId,
		hasStandaloneMemoryEvents: () => hasStandaloneMemory
	});

	let heroGlowColor = $derived(settingsStore.settings.appearance.heroComposer.glowColor);

	let faceExpression = $derived(
		faceExpressionForTurn({
			running: sessionStreaming,
			failed: chatStore.hasRunError(sessionId),
			items: threadItems,
			now: clocks.now,
			holdRest: layout.holdingFirstTurn
		})
	);

	const artifactFold: ArtifactFoldController = {
		collapsed: (key) => shellStore.isArtifactCollapsed(sessionId, key),
		inPanel: (key) => shellStore.isArtifactOpenInPanel(sessionId, key),
		toggle: (key) => shellStore.toggleArtifactCollapsed(sessionId, key)
	};

	let stackContext = $derived<AssistantStackContext>({
		sessionId,
		now: clocks.now,
		heroGlowColor,
		copiedId: clocks.copiedId,
		fold,
		toolFoldLabel: (item) =>
			formatToolFoldLabel(item, clocks.now, settingsStore.settings.cometmind.mcp.servers),
		onCopyMessage: clocks.copyMessage,
		onNotifyAgent,
		onStartJob,
		artifactFold,
		onOpenArtifact: shellStore.canOpenArtifactForSession(sessionId)
			? (artifact) => void shellStore.openArtifactForSession(sessionId, artifact)
			: undefined
	});

	let showMessages = $derived(
		threadItems.length > 0 || (isSessionSynced && awaitingFirstAssistant && !firstUserId)
	);
	let transcriptFadeIn = $derived(
		awaitingFirstAssistant || scroll.isInitialTranscriptPaint ? { duration: 0 } : TRANSCRIPT_IN
	);

	function onThreadScroll() {
		scroll.onScroll();
	}
</script>

<div class="thread-wrap">
	<div
		class="thread scrollbar-none"
		bind:this={scrollerEl}
		onscroll={onThreadScroll}
		style:--thread-user-pin-offset-followup="{scroll.userPinScrollMargin}px"
		role="log"
		aria-label="Conversation"
		aria-live="polite"
	>
		<div class="thread-inner">
			{#if showMessages}
				<div
					class="thread-messages"
					class:hydrating={scroll.isInitialTranscriptPaint}
					in:fade={transcriptFadeIn}
				>
					{#if layout.leadingSlot}
						<FirstTurnAssistantSlot
							slot={layout.leadingSlot}
							{avatarSrc}
							{avatarToken}
							seed={`${resolvedPersona.id}:${sessionId}`}
							expression={faceExpression}
							{stackContext}
						/>
					{/if}

					{#if threadTurns.length > 0}
						<div
							class="thread-virtual"
							style:height="{virtual.virtualWindow.totalHeight}px"
						>
							{#each virtual.visibleTurns as entry (entry.item.id)}
								<ChatThreadTurn
									{entry}
									turn={layout.turns[entry.index]}
									{avatarSrc}
									{avatarToken}
									seed={`${resolvedPersona.id}:${sessionId}`}
									expression={faceExpression}
									{stackContext}
									memoryCycleTick={clocks.memoryCycleTick}
									activePinnedUserId={scroll.activePinnedUserId}
									activeTurnMinHeight={scroll.activeTurnMinHeight}
									measureTurnHeight={virtual.measureTurnHeight}
									onTurnMeasured={virtual.onTurnMeasured}
								/>
							{/each}
						</div>
					{/if}
				</div>
			{/if}
		</div>
	</div>
	{#if sessionFind.open}
		<SessionFindBar controller={sessionFind} />
	{/if}
	{#if scroll.showJumpToBottom}
		<JumpToBottom onclick={scroll.jumpToBottom} />
	{/if}
</div>

<style>
	.thread-wrap {
		position: absolute;
		inset: 0;
	}

	:global(::highlight(session-find-match)) {
		background: color-mix(in srgb, var(--color-facc15) 48%, transparent);
		color: inherit;
	}

	:global(::highlight(session-find-active)) {
		background: color-mix(in srgb, var(--color-f59e0b) 72%, transparent);
		color: inherit;
	}

	.thread {
		position: absolute;
		inset: 0;
		overflow-y: auto;
		overflow-x: hidden;
		overflow-anchor: none;
		padding: var(--space-32) var(--chat-gutter) var(--thread-padding-bottom);
	}

	.thread-inner {
		--chat-content-column: calc(100% - var(--chat-avatar-size) - var(--chat-row-gap));
		--chat-assistant-column: var(--chat-content-column);
		width: 100%;
		max-width: var(--chat-thread-width);
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-14);
	}

	.thread-messages {
		display: flex;
		flex-direction: column;
		gap: var(--space-14);
		width: 100%;
		transition: opacity var(--duration-session-switch) var(--ease-smooth);
	}

	.thread-virtual {
		position: relative;
		width: 100%;
	}

	.thread-messages.hydrating {
		opacity: 0;
		pointer-events: none;
	}

	@media (min-width: 768px) {
		.thread {
			padding: var(--space-40) var(--chat-gutter) var(--thread-padding-bottom);
		}

		.thread-inner {
			gap: var(--space-16);
		}
	}

	@media (min-width: 1024px) {
		.thread {
			padding: var(--space-48) var(--chat-gutter) var(--thread-padding-bottom);
		}

		.thread-inner {
			gap: var(--space-18);
		}
	}

	@media (min-width: 1280px) {
		.thread {
			padding: 56px var(--chat-gutter) var(--thread-padding-bottom);
		}
	}
</style>
