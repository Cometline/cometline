import { untrack } from 'svelte';
import type { ChatItem } from '#lib/stores/chat.svelte.js';
import { chatStore } from '#lib/stores/chat.svelte.js';
import { shellStore } from '#lib/stores/shell.svelte.js';

export interface SessionPhaseDeps {
	getSessionId: () => string;
	abortFlights: () => void;
}

export function bindSessionPhase(sessionId: string) {
	chatStore.bindSession(sessionId);
	// Remount-equivalent: empty sessions center (hero), sessions with
	// content/in-flight dock. Do not dock solely because isLoading — that
	// leaves the composer stuck docked after /change → empty fork.
	if (chatStore.hasCachedConversationTurns(sessionId) || chatStore.hasInFlightTurn(sessionId)) {
		shellStore.dockComposer();
	} else {
		shellStore.centerComposer();
	}
}

export function syncComposerPhase(
	sessionId: string,
	opts: {
		hasVisibleConversation: boolean;
		firstTurnActive: boolean;
		awaitingFirstAssistant: boolean;
	}
) {
	const { hasVisibleConversation, firstTurnActive, awaitingFirstAssistant } = opts;
	if (chatStore.sessionID !== sessionId) return;
	if (firstTurnActive) return;

	const empty = !chatStore.hasCachedConversationTurns(sessionId);
	// Soft /change into an empty fork (status-only system note counts as empty):
	// mid-switch visibility flags must not dock after we just centered —
	// emptiness wins until real user/assistant content or first-turn prepare.
	if (empty && !awaitingFirstAssistant) {
		shellStore.centerComposer();
		return;
	}

	if (hasVisibleConversation) {
		shellStore.dockComposer();
	} else if (!awaitingFirstAssistant) {
		// Keep hero/EmptyChatState while an empty transcript loads — do not
		// wait for !isLoading (that used to leave a docked composer stuck).
		shellStore.centerComposer();
	}
}

function hasTurns(list: readonly ChatItem[]) {
	return list.some((item) => item.type === 'user' || item.type === 'assistant');
}

export function createSessionPhase(deps: SessionPhaseDeps) {
	let firstTurnActive = $state(false);
	let firstTurnFlightDone = $state(false);
	let firstTurnHandoffPending = $state(false);
	let awaitingFirstAssistant = $state(false);
	let snapshotItems = $state.raw<ChatItem[]>([]);
	let snapshotSynced = $state(false);

	const liveItems = $derived(
		chatStore.sessionID === deps.getSessionId() ? chatStore.items : null
	);

	$effect(() => {
		const items = liveItems;
		if (!items) return;
		snapshotItems = items;
		snapshotSynced = true;
	});

	const hasVisibleConversation = $derived.by(() => {
		if (firstTurnActive || awaitingFirstAssistant) return true;
		const sessionId = deps.getSessionId();
		if (chatStore.sessionID === sessionId) return hasTurns(chatStore.items);
		// Status-only fork notes do not count, so EmptyChatState stays up.
		if (!chatStore.hasCachedConversationTurns(sessionId)) return false;
		if (!snapshotSynced) return true;
		return hasTurns(snapshotItems);
	});

	// One place applies dock/center. firstTurnActive returns early so a
	// mid-flight flag write cannot dock over the overlay.
	$effect(() => {
		const visible = hasVisibleConversation;
		const active = firstTurnActive;
		const awaiting = awaitingFirstAssistant;
		syncComposerPhase(deps.getSessionId(), {
			hasVisibleConversation: visible,
			firstTurnActive: active,
			awaitingFirstAssistant: awaiting
		});
		if (!visible && !active && !awaiting) {
			firstTurnFlightDone = false;
		}
	});

	function onSession(sessionId: string) {
		untrack(() => {
			deps.abortFlights();
			firstTurnActive = false;
			firstTurnHandoffPending = false;
			const turns = chatStore.hasCachedConversationTurns(sessionId);
			awaitingFirstAssistant = chatStore.isAwaitingFirstAssistant(sessionId);
			// No user/assistant yet: explicitly false. Do NOT use !awaiting
			// (true when idle) which marks flight done after soft swaps.
			firstTurnFlightDone = turns;
			if (!turns && !awaitingFirstAssistant) {
				snapshotItems = [];
				snapshotSynced = true;
				shellStore.centerComposer();
			} else {
				snapshotSynced = false;
			}
		});
	}

	return {
		get hasVisibleConversation() {
			return hasVisibleConversation;
		},
		get firstTurnActive() {
			return firstTurnActive;
		},
		get firstTurnFlightDone() {
			return firstTurnFlightDone;
		},
		get firstTurnHandoffPending() {
			return firstTurnHandoffPending;
		},
		get awaitingFirstAssistant() {
			return awaitingFirstAssistant;
		},
		get snapshotSynced() {
			return snapshotSynced;
		},
		onSession,
		setFirstTurnActive(value: boolean) {
			firstTurnActive = value;
		},
		setFirstTurnFlightDone(value: boolean) {
			firstTurnFlightDone = value;
		},
		setFirstTurnHandoffPending(value: boolean) {
			firstTurnHandoffPending = value;
		},
		setAwaitingFirstAssistant(value: boolean) {
			awaitingFirstAssistant = value;
		}
	};
}
