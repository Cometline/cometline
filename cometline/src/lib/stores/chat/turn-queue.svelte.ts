import type { ChatTurnPayload, PostMessageRequest, QueuedMessage } from '#lib/types.js';

export function toPostMessageRequest(payload: ChatTurnPayload): PostMessageRequest {
	return {
		text: payload.text,
		display_text: payload.displayText,
		images: payload.images?.map((image) => ({
			media_type: image.media_type,
			data: image.data
		})),
		file_paths: payload.filePaths,
		web_contexts: payload.webContexts,
		reasoning_effort: payload.reasoningEffort,
		agent_mode: payload.agentMode
	};
}

function signature(payload: ChatTurnPayload): string {
	return JSON.stringify({
		text: payload.text,
		displayText: payload.displayText ?? '',
		images: payload.images?.map((image) => image.data) ?? [],
		filePaths: payload.filePaths ?? [],
		webContexts: payload.webContexts ?? [],
		reasoningEffort: payload.reasoningEffort ?? '',
		agentMode: payload.agentMode ?? ''
	});
}

const MAX_EARLY_POPS = 32;

/** What the stream runner and turn events tell the turn owner about the server queue. */
export interface ServerQueueEvents {
	admitted(sessionId: string, id: string, payload: ChatTurnPayload): void;
	popped(sessionId: string, id: string): ChatTurnPayload | undefined;
}

export class TurnQueue {
	items = $state.raw<QueuedMessage[]>([]);
	processing = false;
	disposed = false;
	#runTurn: (payload: ChatTurnPayload) => Promise<void>;
	#admitted = new Set<string>();
	#earlyPops = new Set<string>();
	#nextID = 0;

	constructor(runTurn: (payload: ChatTurnPayload) => Promise<void>) {
		this.#runTurn = runTurn;
	}

	enqueue(payload: ChatTurnPayload): Promise<boolean> {
		if (this.disposed) return Promise.resolve(false);
		if (!this.processing) return this.#run(payload);
		if (this.#isDuplicate(payload)) return Promise.resolve(false);
		this.#nextID += 1;
		this.items = [...this.items, { id: `queued-${Date.now()}-${this.#nextID}`, ...payload }];
		return Promise.resolve(true);
	}

	admit(id: string, payload: ChatTurnPayload): boolean {
		if (this.disposed) return false;
		// The pop event can arrive before the admission response.
		if (this.#earlyPops.delete(id)) return true;
		if (this.#isDuplicate(payload)) return false;
		this.#admitted.add(id);
		this.items = [...this.items, { id, ...payload }];
		return true;
	}

	pop(id: string): ChatTurnPayload | undefined {
		const item = this.#take(id);
		if (item) return item;
		this.#earlyPops.add(id);
		if (this.#earlyPops.size > MAX_EARLY_POPS) {
			this.#earlyPops.delete(this.#earlyPops.values().next().value!);
		}
		return undefined;
	}

	blockUntil(task: Promise<unknown>) {
		if (this.processing) {
			void task.catch(() => undefined);
			return;
		}
		void this.#run(undefined, task);
	}

	/** Returns the removed item and whether the server holds it. */
	remove(id: string): { admitted: boolean } | undefined {
		const admitted = this.#admitted.has(id);
		return this.#take(id) ? { admitted } : undefined;
	}

	/** Returns the ids of removed items the server holds. */
	clear(): string[] {
		const admitted = [...this.#admitted];
		this.#admitted.clear();
		if (this.items.length) this.items = [];
		return admitted;
	}

	dispose() {
		this.disposed = true;
		this.clear();
	}

	#take(id: string): QueuedMessage | undefined {
		const item = this.items.find((candidate) => candidate.id === id);
		if (!item) return undefined;
		this.items = this.items.filter((candidate) => candidate !== item);
		if (this.#admitted.delete(id)) {
			// Pops arrive mid-reduction of a stream event; resume after it is applied.
			queueMicrotask(() => {
				if (!this.processing && this.#canDrain()) void this.#run();
			});
		}
		return item;
	}

	#canDrain() {
		return this.items.length > 0 && !this.#admitted.has(this.items[0].id);
	}

	#isDuplicate(payload: ChatTurnPayload): boolean {
		const sig = signature(payload);
		return this.items.some((item) => signature(item) === sig);
	}

	async #run(initial?: ChatTurnPayload, barrier?: Promise<unknown>): Promise<boolean> {
		this.processing = true;
		try {
			if (barrier) await barrier.catch(() => undefined);
			if (initial) await this.#runSafely(initial);
			while (this.#canDrain()) {
				const [{ id: _id, ...payload }, ...rest] = this.items;
				this.items = rest;
				await this.#runSafely(payload);
			}
		} finally {
			this.processing = false;
		}
		return true;
	}

	async #runSafely(payload: ChatTurnPayload) {
		try {
			await this.#runTurn(payload);
		} catch {
			// A failed turn must not strand later user messages in the queue. The
			// turn owner is responsible for rendering its error; the queue only
			// guarantees FIFO progress for the remaining submissions.
		}
	}
}
