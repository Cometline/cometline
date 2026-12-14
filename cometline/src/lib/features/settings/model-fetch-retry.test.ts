import { describe, expect, it, vi } from 'vitest';
import {
	fetchWithModelRetry,
	isTransientModelFetchError,
	modelFetchErrorMessage,
	modelFetchRetryDelay,
	MODEL_FETCH_MAX_ATTEMPTS,
	ModelFetchFailure
} from './model-fetch-retry';

const networkError = () => new Error('Failed to reach https://x.test/v1/models: fetch failed');

describe('modelFetchRetryDelay', () => {
	it('doubles after every failed attempt', () => {
		expect([1, 2, 3].map((attempt) => modelFetchRetryDelay(attempt))).toEqual([
			1000, 2000, 4000
		]);
	});
});

describe('modelFetchErrorMessage', () => {
	it('drops the Electron IPC prefix', () => {
		const err = new Error(
			"Error invoking remote method 'cometline:fetch-provider-models': Error: 401: bad key"
		);
		expect(modelFetchErrorMessage(err)).toBe('401: bad key');
	});
});

describe('isTransientModelFetchError', () => {
	it.each([
		'Failed to reach https://x.test/v1/models: fetch failed',
		"Error invoking remote method 'c': Error: 503: unavailable",
		'429: slow down',
		'408: timeout'
	])('retries %s', (message) => {
		expect(isTransientModelFetchError(new Error(message))).toBe(true);
	});

	it.each([
		'401: bad key',
		'404: not found',
		'API key is required',
		'No models returned by xAI',
		'Timed out after 30s contacting https://x.test/v1/models.'
	])('does not retry %s', (message) => {
		expect(isTransientModelFetchError(new Error(message))).toBe(false);
	});
});

describe('fetchWithModelRetry', () => {
	it('returns the first success without sleeping', async () => {
		const sleep = vi.fn(async () => {});
		await expect(fetchWithModelRetry(async () => 'ok', { sleep })).resolves.toBe('ok');
		expect(sleep).not.toHaveBeenCalled();
	});

	it('backs off exponentially and recovers', async () => {
		const run = vi
			.fn<() => Promise<string>>()
			.mockRejectedValueOnce(networkError())
			.mockRejectedValueOnce(networkError())
			.mockResolvedValueOnce('ok');
		const sleep = vi.fn(async () => {});
		const attempts: number[] = [];
		await expect(
			fetchWithModelRetry(run, { sleep, onAttempt: (n) => attempts.push(n) })
		).resolves.toBe('ok');
		expect(sleep.mock.calls).toEqual([[1000], [2000]]);
		expect(attempts).toEqual([1, 2, 3]);
	});

	it('stops after the attempt cap and reports how many were made', async () => {
		const run = vi.fn(async () => {
			throw networkError();
		});
		const sleep = vi.fn(async () => {});
		const failure = await fetchWithModelRetry(run, { sleep }).catch((e: unknown) => e);
		expect(failure).toBeInstanceOf(ModelFetchFailure);
		expect((failure as ModelFetchFailure).attempts).toBe(MODEL_FETCH_MAX_ATTEMPTS);
		expect(run).toHaveBeenCalledTimes(MODEL_FETCH_MAX_ATTEMPTS);
		expect(sleep.mock.calls).toEqual([[1000], [2000], [4000]]);
	});

	it('fails immediately on errors that waiting cannot fix', async () => {
		const run = vi.fn(async () => {
			throw new Error('401: bad key');
		});
		const sleep = vi.fn(async () => {});
		const failure = (await fetchWithModelRetry(run, { sleep }).catch(
			(e: unknown) => e
		)) as ModelFetchFailure;
		expect(failure.attempts).toBe(1);
		expect(failure.message).toBe('401: bad key');
		expect(run).toHaveBeenCalledTimes(1);
		expect(sleep).not.toHaveBeenCalled();
	});
});
