import type { AgentMode, ImageAttachment } from '#lib/types.js';

export interface WebContext {
	kind: 'page' | 'file' | 'terminal' | 'message';
	title?: string;
	source: string;
	content: string;
}

export interface ChatTurnPayload {
	text: string;
	displayText?: string;
	images?: ImageAttachment[];
	filePaths?: string[];
	webContexts?: WebContext[];
	reasoningEffort?: string;
	agentMode?: AgentMode;
}

export interface StartChatAdapter {
	readonly sessionId: string;
	readonly hasVisibleConversation: boolean;

	send(payload: ChatTurnPayload | string, opts?: { skipUser?: boolean }): Promise<void>;

	onUserMessageFlight?(
		payload: ChatTurnPayload | string,
		ctx: { firstTurn: boolean }
	): void | Promise<void>;

	onFirstTurnComplete?(): void;

	refreshSession(): Promise<void>;
}

export async function startChat(
	adapter: StartChatAdapter,
	payloadOrText: ChatTurnPayload | string
): Promise<void> {
	const payload = typeof payloadOrText === 'string' ? { text: payloadOrText } : payloadOrText;
	const firstTurn = !adapter.hasVisibleConversation;
	const usesFlight = Boolean(adapter.onUserMessageFlight);

	if (usesFlight) {
		await adapter.onUserMessageFlight!(payload.images?.length ? payload : payload.text, {
			firstTurn
		});
	}

	await adapter.send(payloadOrText, { skipUser: usesFlight ? true : firstTurn });

	if (firstTurn && adapter.onFirstTurnComplete) {
		adapter.onFirstTurnComplete();
	}

	void adapter.refreshSession();
}
