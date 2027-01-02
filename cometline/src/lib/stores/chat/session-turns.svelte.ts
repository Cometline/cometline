import { tick } from 'svelte';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { deleteQueuedPrompt, enqueueSessionPrompt, getSession } from '#lib/client/cometmind.js';
import { commitSidebarWorkspaceForSession } from '#lib/actions/commit-sidebar-workspace.js';
import { messageContextRefsFromWebContexts } from '#lib/features/chat/message-context.js';
import type { PendingUnsentDraft } from '#lib/features/composer/composer-history.js';
import { composerHistoryStore } from '#lib/stores/composer-history.svelte.js';
import { sessionStore } from '#lib/stores/session.svelte.js';
import type { ChatTurnPayload, ImageAttachment, QueuedMessage } from '#lib/types.js';
import type { SessionCache } from './session-cache.svelte';
import type { StreamRunner } from './stream-runner.svelte';
import type { TranscriptLoader } from './transcript-loader.svelte';
import type { TurnEvents } from './turn-events.svelte';
import { markCompacting, runContextCompaction, waitForContextCompaction } from './turn-compaction';
import { toPostMessageRequest, TurnQueue, type ServerQueueEvents } from './turn-queue.svelte';

export interface FirstTurnFlight {
	text: string;
	images?: ImageAttachment[];
	/** Adds the hidden user bubble and starts the send. */
	stageUser(text: string, images?: ImageAttachment[]): string;
	revealStagedUser(): void;
}

/** Presentation hooks of a mounted chat view. */
export interface TurnView {
	getSessionId(): string;
	playFirstTurn(flight: FirstTurnFlight): void | Promise<void>;
	endFirstTurn(): void;
	restoreDraft(draft: PendingUnsentDraft): void;
}

type TurnChat = Pick<
	SessionCache,
	| 'isStreamingFor'
	| 'whenStreamEnds'
	| 'hasInFlightTurn'
	| 'getCachedItemCount'
	| 'hasCachedConversationTurns'
> &
	Pick<TranscriptLoader, 'loadTranscript' | 'refreshTranscript'> &
	Pick<
		TurnEvents,
		| 'stageUserForSession'
		| 'removeUserFromSession'
		| 'revealStagedUserForSession'
		| 'noteContextBudget'
	> &
	Pick<StreamRunner, 'send' | 'resumeRun' | 'cancel'> & {
		boundSession: () => string | null;
	};

const NO_TURNS: readonly QueuedMessage[] = [];

function findSession(sessionId: string) {
	return sessionStore.sessions.find((session) => session.id === sessionId);
}

async function refreshSessionMetadata(sessionId: string) {
	const apply = async () => {
		const latest = await getSession(sessionId);
		sessionStore.patchSessionMetadata(sessionId, {
			title: latest.title,
			token_usage: latest.token_usage,
			updated_at: latest.updated_at
		});
	};
	try {
		await apply();
		setTimeout(() => {
			void apply().catch(() => undefined);
		}, 2500);
	} catch {
		/* ignore */
	}
}

export function createSessionTurns(chat: TurnChat) {
	const queues = new SvelteMap<string, TurnQueue>();
	const compacting = new SvelteSet<string>();
	const deferred = new Map<string, ChatTurnPayload>();
	const views = new Set<TurnView>();

	function queueFor(sessionId: string): TurnQueue {
		let queue = queues.get(sessionId);
		if (!queue) {
			const created: TurnQueue = new TurnQueue((payload) =>
				runTurn(sessionId, created, payload)
			);
			queue = created;
			queues.set(sessionId, queue);
		}
		return queue;
	}

	function viewFor(sessionId: string): TurnView | undefined {
		for (const view of views) {
			if (view.getSessionId() === sessionId) return view;
		}
		return undefined;
	}

	function ownsCompaction(sessionId: string) {
		return compacting.has(sessionId);
	}

	function isCompacting(sessionId: string) {
		return ownsCompaction(sessionId) || Boolean(findSession(sessionId)?.compacting);
	}

	function isBusy(sessionId: string) {
		if (!sessionId) return false;
		return (
			chat.isStreamingFor(sessionId) ||
			ownsCompaction(sessionId) ||
			(findSession(sessionId)?.running ?? false)
		);
	}

	function reject(sessionId: string, payload: ChatTurnPayload) {
		const draft: PendingUnsentDraft = {
			text: payload.displayText ?? payload.text,
			images: payload.images
		};
		composerHistoryStore.stashUnsent(sessionId, draft);
		viewFor(sessionId)?.restoreDraft(draft);
	}

	/** Resolves 'unavailable' when the server has no run that can take the turn. */
	async function admit(
		sessionId: string,
		queue: TurnQueue,
		payload: ChatTurnPayload
	): Promise<boolean | 'unavailable'> {
		let admitted: { id?: string; status: string };
		try {
			admitted = await enqueueSessionPrompt(sessionId, toPostMessageRequest(payload));
		} catch (err) {
			const message = err instanceof Error ? err.message : '';
			if (message.includes('session_idle') || message.includes('session_compacting')) {
				return 'unavailable';
			}
			if (!queue.disposed) reject(sessionId, payload);
			return false;
		}
		if (admitted.status === 'duplicate' || !admitted.id) return false;
		return queue.admit(admitted.id, payload);
	}

	async function send(
		sessionId: string,
		queue: TurnQueue,
		payload: ChatTurnPayload,
		unstage: () => void
	) {
		let skipUser = true;
		while (!queue.disposed) {
			// Another stream attached while this turn was held.
			if (chat.isStreamingFor(sessionId)) {
				unstage();
				skipUser = false;
				if ((await admit(sessionId, queue, payload)) !== 'unavailable') return;
				await chat.whenStreamEnds(sessionId);
				continue;
			}
			const outcome = await chat.send(sessionId, payload, {
				skipUser,
				onConflict: () => reject(sessionId, payload)
			});
			if (outcome === 'session_compacting') {
				skipUser = true;
				await waitForContextCompaction(sessionId);
			} else if (outcome === 'session_running') {
				skipUser = false;
			} else {
				return;
			}
		}
	}

	async function runTurn(sessionId: string, queue: TurnQueue, payload: ChatTurnPayload) {
		const text = payload.displayText ?? payload.text;
		const { images } = payload;
		// No user/assistant yet — not raw item count. Fork AppendSystemMessage
		// becomes a status row and must not skip FirstTurnFlight.
		const firstTurn = !chat.hasCachedConversationTurns(sessionId);
		const contexts = messageContextRefsFromWebContexts(payload.webContexts);
		let stagedUserId: string | undefined;
		let sending: Promise<void> | undefined;
		const unstage = () => {
			if (stagedUserId) chat.removeUserFromSession(sessionId, stagedUserId);
			stagedUserId = undefined;
		};
		const startSend = () => {
			if (!sending) {
				sending = send(sessionId, queue, payload, unstage);
				void sending.catch(() => undefined);
			}
			return sending;
		};
		const stageUser = (stagedText: string, stagedImages?: ImageAttachment[]) => {
			stagedUserId ??= chat.stageUserForSession(
				sessionId,
				stagedText,
				stagedImages,
				contexts
			);
			void startSend();
			return stagedUserId;
		};
		const revealStagedUser = () => chat.revealStagedUserForSession(sessionId);

		try {
			commitSidebarWorkspaceForSession(findSession(sessionId) ?? sessionStore.current);

			const view = viewFor(sessionId);
			let revealed: Promise<void> | undefined;
			if (chat.isStreamingFor(sessionId)) {
				void startSend();
			} else if (view && firstTurn) {
				try {
					await view.playFirstTurn({ text, images, stageUser, revealStagedUser });
				} catch {
					// A flight failure must not lose or strand the user turn.
					if (!stagedUserId && !sending) stageUser(text, images);
				} finally {
					revealStagedUser();
				}
			} else {
				stageUser(text, images);
				if (view) revealed = tick().then(revealStagedUser);
				else revealStagedUser();
			}

			await startSend();
			await revealed;
		} catch {
			unstage();
			if (!queue.disposed) reject(sessionId, payload);
			if (firstTurn) viewFor(sessionId)?.endFirstTurn();
			return;
		}
		if (firstTurn) viewFor(sessionId)?.endFirstTurn();
		if (!queue.disposed) void refreshSessionMetadata(sessionId);
	}

	async function submit(sessionId: string, input: ChatTurnPayload | string): Promise<boolean> {
		const payload = typeof input === 'string' ? { text: input } : input;
		const queue = queueFor(sessionId);
		// The server queue refuses turns during compaction; hold them here instead.
		if (isBusy(sessionId) && !isCompacting(sessionId)) {
			const admitted = await admit(sessionId, queue, payload);
			if (admitted !== 'unavailable') return admitted;
		}
		return queue.enqueue(payload);
	}

	function deleteOnServer(sessionId: string, id: string) {
		void deleteQueuedPrompt(sessionId, id).catch(() => undefined);
	}

	function removeQueued(sessionId: string, id: string): boolean {
		const removed = queues.get(sessionId)?.remove(id);
		if (removed?.admitted) deleteOnServer(sessionId, id);
		return Boolean(removed);
	}

	function clearQueue(sessionId: string) {
		for (const id of queues.get(sessionId)?.clear() ?? []) deleteOnServer(sessionId, id);
	}

	function defer(sessionId: string, payload: ChatTurnPayload) {
		deferred.set(sessionId, payload);
	}

	function startDeferred(sessionId: string): boolean {
		const payload = deferred.get(sessionId);
		if (!payload) return false;
		deferred.delete(sessionId);
		void queueFor(sessionId).enqueue(payload);
		return true;
	}

	async function loadSession(sessionId: string, queue: TurnQueue) {
		let running = findSession(sessionId)?.running ?? false;
		let held = ownsCompaction(sessionId);
		try {
			const latest = await getSession(sessionId);
			running = latest.running;
			held = held || Boolean(latest.compacting);
			sessionStore.updateSession(latest);
		} catch {
			/* ignore */
		}
		if (queue.disposed) return;
		if (
			!deferred.has(sessionId) &&
			!chat.hasInFlightTurn(sessionId) &&
			chat.getCachedItemCount(sessionId) === 0
		) {
			// loadTranscript rebinds the chat store, so a session the user left
			// during the round trip only fills its cache.
			if (chat.boundSession() === sessionId) await chat.loadTranscript(sessionId);
			else await chat.refreshTranscript(sessionId);
		}
		if (running && !held && !queue.disposed) await chat.resumeRun(sessionId);
	}

	function activate(sessionId: string) {
		if (startDeferred(sessionId)) return;
		const queue = queueFor(sessionId);
		queue.blockUntil(loadSession(sessionId, queue));
	}

	function cancel(sessionId: string) {
		void chat.cancel(sessionId, ownsCompaction(sessionId));
	}

	function compact(sessionId: string) {
		if (!sessionId || isBusy(sessionId) || chat.hasInFlightTurn(sessionId)) return;
		const queue = queueFor(sessionId);
		if (queue.processing) return;
		compacting.add(sessionId);
		markCompacting(sessionId);
		queue.blockUntil(
			runContextCompaction(sessionId, chat.noteContextBudget, () => {
				compacting.delete(sessionId);
			})
		);
	}

	function attachView(view: TurnView): () => void {
		views.add(view);
		return () => {
			views.delete(view);
		};
	}

	function notePopped(sessionId: string, id: string) {
		if (id) queues.get(sessionId)?.pop(id);
	}

	sessionStore.onSessionRemoved((sessionId) => {
		deferred.delete(sessionId);
		queues.get(sessionId)?.dispose();
		queues.delete(sessionId);
	});

	const serverQueue: ServerQueueEvents = {
		admitted(sessionId, id, payload) {
			queues.get(sessionId)?.admit(id, payload);
		},
		popped(sessionId, id) {
			return queues.get(sessionId)?.pop(id);
		}
	};

	const api = {
		submit,
		queued: (sessionId: string): readonly QueuedMessage[] =>
			queues.get(sessionId)?.items ?? NO_TURNS,
		isBusy,
		isCompacting,
		ownsCompaction,
		removeQueued,
		clearQueue,
		cancel,
		compact,
		activate,
		defer,
		startDeferred,
		attachView,
		notePopped
	};
	return { api, serverQueue };
}
