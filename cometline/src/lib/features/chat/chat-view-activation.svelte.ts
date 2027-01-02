import { tick } from 'svelte';
import { sessionTurns } from '#lib/stores/chat.svelte.js';
import { shellStore } from '#lib/stores/shell.svelte.js';
import { composerHistoryStore } from '#lib/stores/composer-history.svelte.js';
import { shouldApplyComposerFocus } from '#lib/features/chat/composer-focus.js';
import { bindSessionPhase } from '#lib/features/chat/session-phase.svelte.js';
import type { PendingUnsentDraft } from '#lib/features/composer/composer-history.js';

export interface ChatViewComposerHandle {
	focus: () => void;
	restoreDraft: (draft: PendingUnsentDraft) => boolean;
}

export function createChatViewActivation(deps: {
	getSessionId: () => string;
	getComposer: () => ChatViewComposerHandle | null;
	syncSessionFromStore: () => void;
}) {
	const composerFocusRequest = $derived(shellStore.composerFocusRequest);
	let lastAppliedComposerFocusId = $state(0);
	let activatedSessionId = $state<string | null>(null);
	let activationRun = 0;

	function restoreDraft(draft: PendingUnsentDraft) {
		deps.getComposer()?.restoreDraft(draft);
	}

	async function activateSession(id: string, run: number) {
		await tick();
		if (activationRun !== run || deps.getSessionId() !== id) return;
		const pendingDraft = composerHistoryStore.getPending(id);
		if (pendingDraft) deps.getComposer()?.restoreDraft(pendingDraft);
		sessionTurns.activate(id);
		if (shellStore.focusedPane !== 'chat') return;
		if (composerFocusRequest.sessionId !== id) {
			shellStore.requestComposerFocus(id);
		}
		deps.getComposer()?.focus();
	}

	function activate() {
		const sessionId = deps.getSessionId();
		if (!sessionId) return;
		if (activatedSessionId === sessionId) return;
		activatedSessionId = sessionId;
		const run = ++activationRun;
		bindSessionPhase(sessionId);
		deps.syncSessionFromStore();
		void activateSession(sessionId, run);
	}

	function applyComposerFocusRequest() {
		if (
			!shouldApplyComposerFocus({
				requestId: composerFocusRequest.id,
				requestSessionId: composerFocusRequest.sessionId,
				sessionId: deps.getSessionId(),
				focusedPane: shellStore.focusedPane,
				lastAppliedRequestId: lastAppliedComposerFocusId
			})
		)
			return;
		lastAppliedComposerFocusId = composerFocusRequest.id;
		deps.getComposer()?.focus();
	}

	return { restoreDraft, activate, applyComposerFocusRequest };
}
