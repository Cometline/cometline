import { browser } from '$app/env';
import { DEFAULT_PERSONA_ID } from '#lib/personas/builtins.js';
import { activeSpaceId } from '#lib/space-id.js';
import type { AgentMode, ImageAttachment, Session } from '#lib/types.js';
import type { WebContext } from '#lib/actions/start-chat.js';
import { publishWindowSync, subscribeWindowSync } from '#lib/window-sync.js';
import { unreadSessionOutputStore } from '#lib/stores/unread-session-output.svelte.js';
import { applySessionMetadata, type SessionMetadataPatch } from '#lib/sessions/session-metadata.js';

export interface PendingMessage {
	sessionId: string;
	text: string;
	displayText?: string;
	images?: ImageAttachment[];
	filePaths?: string[];
	webContexts?: WebContext[];
	agentMode?: AgentMode;
	reasoningEffort?: string;
}

function createSessionStore() {
	let sessions = $state<Session[]>([]);
	let loaded = $state(false);
	let current = $state<Session | null>(null);
	let pendingMessages = $state.raw(new Map<string, Omit<PendingMessage, 'sessionId'>>());
	const removalListeners = new Set<(sessionId: string) => void>();
	const finishListeners = new Set<(session: Session) => void>();

	function writeSession(
		session: Session,
		options: { selectCurrent?: boolean; prepend?: boolean; broadcast?: boolean } = {}
	) {
		unreadSessionOutputStore.rememberSessions([session]);
		// Other windows and background turns can finish after we changed space.
		if ((session.persona_id || DEFAULT_PERSONA_ID) !== activeSpaceId()) return;
		const { selectCurrent = false, prepend = false, broadcast = true } = options;
		const existingIndex = sessions.findIndex((item) => item.id === session.id);
		if (existingIndex === -1) {
			sessions = prepend ? [session, ...sessions] : [...sessions, session];
		} else if (prepend) {
			sessions = [session, ...sessions.filter((item) => item.id !== session.id)];
		} else {
			sessions = sessions.map((item) => (item.id === session.id ? session : item));
		}
		if (selectCurrent || current?.id === session.id) current = session;
		if (broadcast) {
			publishWindowSync({ type: 'session-upsert', session });
		}
	}

	function upsertSession(
		session: Session,
		options: { selectCurrent?: boolean; prepend?: boolean; broadcast?: boolean } = {}
	) {
		writeSession(session, options);
	}

	function selectSession(session: Session | null) {
		current = session;
	}

	function setSessions(list: Session[]) {
		list = list.filter(
			(session) => (session.persona_id || DEFAULT_PERSONA_ID) === activeSpaceId()
		);
		unreadSessionOutputStore.rememberSessions(list);
		const visible = new Set(list.map((session) => session.id));
		for (const session of sessions) {
			if (
				(session.persona_id || DEFAULT_PERSONA_ID) === activeSpaceId() &&
				!visible.has(session.id)
			) {
				unreadSessionOutputStore.remove(session.id);
			}
		}
		sessions = list;
		loaded = true;
		if (current && !list.some((session) => session.id === current?.id)) {
			current = null;
		} else if (current) {
			current = list.find((session) => session.id === current?.id) ?? current;
		}
	}

	function patchSessionMetadata(sessionId: string, patch: SessionMetadataPatch) {
		const existing = sessions.find((item) => item.id === sessionId);
		if (!existing) return;
		writeSession(applySessionMetadata(existing, patch), { prepend: true });
	}

	function setRunning(sessionId: string, running: boolean) {
		const existing = sessions.find((item) => item.id === sessionId);
		if (!existing || existing.running === running) return;
		const next = { ...existing, running };
		writeSession(next);
		if (!running) {
			for (const listener of finishListeners) listener(next);
		}
	}

	function appendSession(session: Session) {
		upsertSession(session, { selectCurrent: true, prepend: true });
	}

	function updateSession(session: Session) {
		upsertSession(session, { prepend: true });
	}

	function removeSession(id: string, options: { broadcast?: boolean } = {}) {
		const { broadcast = true } = options;
		for (const listener of removalListeners) listener(id);
		sessions = sessions.filter((item) => item.id !== id);
		unreadSessionOutputStore.remove(id, broadcast);
		if (current?.id === id) current = null;
		if (broadcast) {
			publishWindowSync({ type: 'session-remove', sessionId: id });
		}
	}

	function discardSession(id: string, options: { broadcast?: boolean } = {}) {
		removeSession(id, options);
		if (pendingMessages.has(id)) {
			const next = new Map(pendingMessages);
			next.delete(id);
			pendingMessages = next;
		}
	}

	function queuePendingMessage(
		sessionId: string,
		text: string,
		images?: ImageAttachment[],
		filePaths?: string[],
		displayText?: string,
		webContexts?: WebContext[],
		agentMode?: AgentMode,
		reasoningEffort?: string
	) {
		pendingMessages = new Map(pendingMessages).set(sessionId, {
			text,
			images,
			filePaths,
			displayText,
			webContexts,
			agentMode,
			reasoningEffort
		});
	}

	function hasPendingMessage(sessionId: string) {
		return pendingMessages.has(sessionId);
	}

	function takePendingMessage(sessionId: string): Omit<PendingMessage, 'sessionId'> | null {
		const message = pendingMessages.get(sessionId);
		if (!message) return null;
		const next = new Map(pendingMessages);
		next.delete(sessionId);
		pendingMessages = next;
		return message;
	}

	if (browser) {
		subscribeWindowSync((message) => {
			if (message.type === 'session-upsert') {
				upsertSession(message.session, { prepend: true, broadcast: false });
				return;
			}
			if (message.type === 'session-remove') {
				removeSession(message.sessionId, { broadcast: false });
			}
		});
	}

	return {
		get sessions() {
			return sessions;
		},
		get loaded() {
			return loaded;
		},
		get current() {
			return current;
		},
		onSessionRemoved(listener: (sessionId: string) => void) {
			removalListeners.add(listener);
			return () => removalListeners.delete(listener);
		},
		onSessionFinished(listener: (session: Session) => void) {
			finishListeners.add(listener);
			return () => finishListeners.delete(listener);
		},
		selectSession,
		setSessions,
		upsertSession,
		appendSession,
		updateSession,
		patchSessionMetadata,
		setRunning,
		removeSession,
		discardSession,
		queuePendingMessage,
		hasPendingMessage,
		takePendingMessage
	};
}

export const sessionStore = createSessionStore();
