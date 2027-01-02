/** Tracks which async replies still belong to the current state. */
export function createReplyGuard() {
	let generation = 0;
	function current() {
		const mine = generation;
		return () => mine === generation;
	}
	return {
		/** Keeps earlier replies valid; the returned check fails after the next `restart`. */
		current,
		/** Invalidates every earlier reply and returns a check for the new one. */
		restart() {
			generation += 1;
			return current();
		}
	};
}

/**
 * Saves with an optimistic check. When CometMind reports `conflict` and the user
 * agrees to overwrite, saves once more without the check.
 */
export async function saveUnlessConflict<Guard, T>(options: {
	guard: Guard;
	conflict: string;
	question: string;
	save: (guard: Guard | undefined) => Promise<T>;
}): Promise<T> {
	try {
		return await options.save(options.guard);
	} catch (error) {
		if (!String(error).includes(options.conflict) || !window.confirm(options.question))
			throw error;
		return options.save(undefined);
	}
}
