import { afterEach, describe, expect, it, vi } from 'vitest';
import { onOllamaPullProgress, pullOllamaModel } from './client';

function stream(...events: object[]) {
	const body = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response(body))
	);
}

afterEach(() => vi.unstubAllGlobals());

describe('pullOllamaModel', () => {
	it('reports progress and returns the installed models', async () => {
		stream(
			{ type: 'progress', model: 'm', status: 'pulling', percent: 50 },
			{ type: 'result', model: 'm', models: [{ name: 'm', modified_at: 'now' }] }
		);
		const seen: (number | undefined)[] = [];
		const stop = onOllamaPullProgress((p) => seen.push(p.percent));
		const result = await pullOllamaModel({ modelName: 'm' });
		stop();
		expect(seen).toEqual([50]);
		expect(result).toEqual({ model: 'm', models: [{ name: 'm', modifiedAt: 'now' }] });
	});

	it('rejects with the error CometMind reports', async () => {
		stream({ type: 'error', error: 'Ollama pull cancelled' });
		await expect(pullOllamaModel({ modelName: 'm' })).rejects.toThrow('cancelled');
	});
});
