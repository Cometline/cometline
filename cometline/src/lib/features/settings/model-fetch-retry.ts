import type { ProviderConfig } from '#lib/types.js';

export const MODEL_FETCH_MAX_ATTEMPTS = 4;
export const MODEL_FETCH_BASE_DELAY_MS = 1000;

export class ModelFetchFailure extends Error {
	readonly attempts: number;

	constructor(message: string, attempts: number) {
		super(message);
		this.name = 'ModelFetchFailure';
		this.attempts = attempts;
	}
}

export function modelFetchLabel(attempt: number) {
	return attempt > 1 ? `Retrying (${attempt}/${MODEL_FETCH_MAX_ATTEMPTS})` : 'Fetch models';
}

/** A recorded failure only describes the base URL and key it came from. */
export function modelFetchEndpointKey(provider: Pick<ProviderConfig, 'baseURL' | 'apiKey'>) {
	return `${provider.baseURL.trim()}\n${provider.apiKey.trim()}`;
}

/** Delay before the retry that follows failed attempt `attempt` (1-based): 1s, 2s, 4s… */
export function modelFetchRetryDelay(attempt: number, baseDelayMs = MODEL_FETCH_BASE_DELAY_MS) {
	return baseDelayMs * 2 ** (attempt - 1);
}

/** Electron prefixes IPC rejections with `Error invoking remote method '…': Error: `. */
export function modelFetchErrorMessage(err: unknown): string {
	const raw = err instanceof Error ? err.message : String(err);
	return raw.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '') || raw;
}

/**
 * Only network failures and 408/429/5xx can heal by waiting. Bad keys, bad URLs, empty lists
 * and 30s timeouts fail the same way again, so they stop at the first attempt.
 * Messages come from fetchModelsFromURL / readModels in electron provider-auth.
 */
export function isTransientModelFetchError(err: unknown): boolean {
	const message = modelFetchErrorMessage(err);
	return /^Failed to reach /.test(message) || /^(408|429|5\d\d): /.test(message);
}

export async function fetchWithModelRetry<T>(
	run: () => Promise<T>,
	options: {
		maxAttempts?: number;
		baseDelayMs?: number;
		sleep?: (ms: number) => Promise<void>;
		onAttempt?: (attempt: number) => void;
	} = {}
): Promise<T> {
	const maxAttempts = options.maxAttempts ?? MODEL_FETCH_MAX_ATTEMPTS;
	const sleep =
		options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
	for (let attempt = 1; ; attempt++) {
		options.onAttempt?.(attempt);
		try {
			return await run();
		} catch (err) {
			if (attempt >= maxAttempts || !isTransientModelFetchError(err)) {
				throw new ModelFetchFailure(modelFetchErrorMessage(err), attempt);
			}
			await sleep(modelFetchRetryDelay(attempt, options.baseDelayMs));
		}
	}
}
