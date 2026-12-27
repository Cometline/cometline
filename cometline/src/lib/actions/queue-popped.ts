import type { ChatTurnPayload } from '#lib/actions/start-chat.js';

type QueuePoppedHandler = (sessionId: string, id: string) => void;
type QueuedPayloadLookup = (sessionId: string, id: string) => ChatTurnPayload | undefined;
type QueuedTurnHandler = (sessionId: string, id: string, payload: ChatTurnPayload) => void;

let handler: QueuePoppedHandler | undefined;
let lookup: QueuedPayloadLookup | undefined;
let queuedTurn: QueuedTurnHandler | undefined;

export function setQueuePoppedHandler(next: QueuePoppedHandler) {
	handler = next;
}

export function setQueuedPayloadLookup(next: QueuedPayloadLookup) {
	lookup = next;
}

export function queuedPayload(sessionId: string, id: string): ChatTurnPayload | undefined {
	return lookup?.(sessionId, id);
}

export function setQueuedTurnHandler(next: QueuedTurnHandler) {
	queuedTurn = next;
}

export function notifyQueuedTurn(sessionId: string, id: string, payload: ChatTurnPayload) {
	if (!id) return;
	queuedTurn?.(sessionId, id, payload);
}

export function notifyQueuePopped(sessionId: string, id: string) {
	if (!id) return;
	handler?.(sessionId, id);
}
