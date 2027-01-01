<script lang="ts">
	import { onMount } from 'svelte';
	import EmptyChatState from '#lib/features/chat/components/EmptyChatState.svelte';
	import Composer from '#lib/features/composer/components/Composer.svelte';
	import HeroComposerFrame from '#lib/features/composer/components/HeroComposerFrame.svelte';
	import { sessionStore } from '#lib/stores/session.svelte.js';
	import { connectionState } from '#lib/stores/runtime.svelte.js';
	import { modelStore } from '#lib/stores/model.svelte.js';
	import { shellStore } from '#lib/stores/shell.svelte.js';
	import { chatStore } from '#lib/stores/chat.svelte.js';
	import { openSettings } from '#lib/actions/open-settings.js';
	import { bootstrapHomeSession } from '#lib/actions/bootstrap-home-session.js';
	import { createNewSession } from '#lib/actions/create-new-session.js';
	import type { ChatTurnPayload } from '#lib/actions/start-chat.js';
	import { foreground } from '#lib/stores/foreground.svelte.js';
	import { composerHistoryStore } from '#lib/stores/composer-history.svelte.js';
	import { gotoSession } from '#lib/routes/session-route.js';
	import { FolderOpen } from '@lucide/svelte';

	let composerRef = $state<ReturnType<typeof Composer> | null>(null);
	let composerFocusRequest = $derived(shellStore.composerFocusRequest);
	let bootMessage = $derived(shellStore.bootMessage);
	let bootstrapError = $state<string | null>(null);
	let bootstrapping = $state(false);
	const draftId = $derived(`home:${foreground.id}`);
	const ready = $derived(
		connectionState.status === 'ready' &&
			sessionStore.loaded &&
			!foreground.switching &&
			!bootstrapping &&
			!!shellStore.workspacePath &&
			shellStore.workspacePath !== '/'
	);

	async function sendFirstMessage(input: ChatTurnPayload | string) {
		if (!ready) return;
		const ownerDraft = draftId;
		const payload = typeof input === 'string' ? { text: input } : input;
		bootstrapping = true;
		bootstrapError = null;
		try {
			const session = await createNewSession(shellStore.workspacePath, true);
			sessionStore.queuePendingMessage(
				session.id,
				payload.text,
				payload.images,
				payload.filePaths,
				payload.displayText,
				payload.webContexts,
				payload.agentMode,
				payload.reasoningEffort
			);
			await gotoSession(session.id);
		} catch (error) {
			const draft = { text: payload.displayText ?? payload.text, images: payload.images };
			composerHistoryStore.stashUnsent(ownerDraft, draft);
			if (draftId === ownerDraft) {
				bootstrapError =
					error instanceof Error ? error.message : 'Failed to start a new chat';
				composerRef?.restoreDraft(draft);
			}
		} finally {
			bootstrapping = false;
		}
	}

	$effect(() => {
		if (
			!composerFocusRequest.id ||
			composerFocusRequest.sessionId !== null ||
			shellStore.focusedPane !== 'chat'
		)
			return;
		composerRef?.focus();
	});

	onMount(() => {
		sessionStore.selectSession(null);
		chatStore.detachActiveSession();
		shellStore.centerComposer();
		shellStore.resetActiveToDefault();
		modelStore.selectDefault();

		let cancelled = false;
		function tryBootstrap() {
			if (!ready) return;
			clearInterval(timer);
			if (!sessionStore.sessions.length) {
				composerRef?.focus();
				return;
			}
			bootstrapping = true;
			void bootstrapHomeSession().catch((err) => {
				if (cancelled) return;
				bootstrapping = false;
				bootstrapError = err instanceof Error ? err.message : 'Failed to open chat';
			});
		}

		const timer = setInterval(tryBootstrap, 150);
		tryBootstrap();
		return () => {
			cancelled = true;
			clearInterval(timer);
		};
	});
</script>

<div class="chat-home hero-layout">
	<div class="empty-region">
		<EmptyChatState />
		{#if bootMessage || bootstrapError}
			<div class="boot-error-wrap">
				<p class="boot-error">{bootstrapError || bootMessage}</p>
				{#if bootMessage}
					<button class="set-workspace-button" onclick={openSettings}>
						<FolderOpen size={14} />
						Set workspace
					</button>
				{/if}
			</div>
		{/if}
	</div>

	<div class="composer-wrapper centered">
		<HeroComposerFrame>
			{#key draftId}
				<Composer
					bind:this={composerRef}
					{draftId}
					onSend={sendFirstMessage}
					disabled={!ready}
					variant="hero"
				/>
			{/key}
		</HeroComposerFrame>
	</div>
</div>

<style>
	.chat-home {
		position: relative;
		flex: 1;
		min-height: 0;
		width: 100%;
		overflow: hidden;
	}

	.chat-home.hero-layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		place-items: center;
		align-content: center;
		gap: clamp(var(--space-1_5rem), 6cqi, var(--space-52));
		padding: clamp(var(--space-1rem), 5cqi, var(--space-48));
		min-width: 0;
		max-width: 100%;
		box-sizing: border-box;
	}

	.chat-home.hero-layout .composer-wrapper {
		position: relative;
		bottom: auto;
		left: auto;
		transform: none;
		width: 100%;
		min-width: 0;
		max-width: 100%;
		box-sizing: border-box;
		padding: 0 var(--chat-gutter);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-12);
		justify-content: center;
	}

	.chat-home.hero-layout .composer-wrapper :global(.hero-composer-frame) {
		width: min(var(--chat-composer-width), 100%);
		min-width: 0;
		max-width: 100%;
		box-sizing: border-box;
	}

	.empty-region {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 0;
	}

	.boot-error-wrap {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-10);
		margin-top: var(--space-18);
	}

	.boot-error {
		margin: 0;
		max-width: 520px;
		font-size: 12px;
		line-height: 1.5;
		color: var(--status-error);
		text-align: center;
	}

	.set-workspace-button {
		display: inline-flex;
		align-items: center;
		gap: var(--space-6);
		padding: var(--space-7) var(--space-11);
		font: inherit;
		font-size: 12px;
		font-weight: 600;
		color: var(--text-main);
		background: var(--ink-alpha-4);
		border: none;
		border-radius: var(--radius-10);
		cursor: pointer;
	}

	.set-workspace-button:hover {
		background: var(--ink-alpha-8);
	}

	@media (max-width: 900px) {
		.chat-home.hero-layout {
			gap: var(--space-40);
			padding: var(--space-32) var(--space-28);
		}
	}
</style>
