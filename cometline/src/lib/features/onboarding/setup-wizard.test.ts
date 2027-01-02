import { describe, expect, it } from 'vitest';
import { defaultMemorySettings } from '#lib/client/cometmind.js';
import { listEmbeddingModelOptions } from '#lib/embedding-models.js';
import { defaultSettings } from '#lib/features/settings/schema.js';
import type { EmbeddingModelOption } from '#lib/embedding-models.js';
import type { ProviderConfig } from '#lib/types.js';
import {
	defaultModelOptions,
	embeddingCandidates,
	resolveDefaultModel,
	stepBlocker,
	compactShortcut,
	completedSetupSettings,
	embeddingReviewLabel,
	embeddingSelectionPayload,
	filterModels,
	initialDefaultProviderId,
	initialSelectedProviderIds,
	PRIVATE_MEMORY,
	PRIVATE_MEMORY_KEY,
	providerLabel,
	toggleEnabledModel
} from './setup-wizard';

function provider(overrides: Partial<ProviderConfig>): ProviderConfig {
	return {
		id: 'openai',
		name: '',
		method: 'openai',
		baseURL: 'https://api.openai.com/v1',
		apiKey: '',
		enabled: false,
		models: [],
		enabledModels: [],
		selectedModel: '',
		...overrides
	} as ProviderConfig;
}

const option: EmbeddingModelOption = {
	providerId: 'openai',
	providerName: 'OpenAI',
	method: 'openai',
	model: 'text-embedding-3-small',
	baseURL: 'https://api.openai.com/v1',
	apiKey: 'sk-test'
} as EmbeddingModelOption;

describe('setup wizard helpers', () => {
	it('labels providers by name, falling back to the method label', () => {
		expect(providerLabel(provider({ name: 'Work' }))).toBe('Work');
		expect(providerLabel(provider({ method: 'xai' }))).toBe('xAI Grok Subscription');
	});

	it('selects enabled providers, else openai, else the first provider', () => {
		expect(
			initialSelectedProviderIds([
				provider({ id: 'a' }),
				provider({ id: 'b', enabled: true })
			])
		).toEqual(['b']);
		expect(
			initialSelectedProviderIds([provider({ id: 'a' }), provider({ id: 'openai' })])
		).toEqual(['openai']);
		expect(initialSelectedProviderIds([provider({ id: 'a' })])).toEqual(['a']);
		expect(initialSelectedProviderIds([])).toEqual([]);
	});

	it('keeps the saved default only when it is selected', () => {
		expect(initialDefaultProviderId('b', ['a', 'b'])).toBe('b');
		expect(initialDefaultProviderId('c', ['a', 'b'])).toBe('a');
		expect(initialDefaultProviderId('c', [])).toBe('');
	});

	it('filters models case-insensitively', () => {
		expect(filterModels(['GPT-5', 'claude'], ' gpt ')).toEqual(['GPT-5']);
		expect(filterModels(['GPT-5', 'claude'], '')).toEqual(['GPT-5', 'claude']);
	});

	it('toggles enabled models and keeps the selected model valid', () => {
		const p = provider({ enabledModels: ['a', 'b'], selectedModel: 'a' });
		expect(toggleEnabledModel(p, 'a')).toEqual({ enabledModels: ['b'], selectedModel: 'b' });
		expect(toggleEnabledModel(p, 'c')).toEqual({
			enabledModels: ['a', 'b', 'c'],
			selectedModel: 'a'
		});
	});

	it('leaves out providers that only serve embeddings', () => {
		expect(
			initialSelectedProviderIds([
				provider({ id: 'a', enabled: true, enabledModels: ['m'] }),
				provider({ id: 'ollama', enabled: true, enabledModels: [PRIVATE_MEMORY.pullName] })
			])
		).toEqual(['a']);
	});

	it('shortens shortcut hints', () => {
		expect(compactShortcut('⌘ ⌥ ArrowRight')).toBe('⌘ ⌥ →');
		expect(compactShortcut('Ctrl + t')).toBe('Ctrl + T');
	});

	it('explains what blocks the provider, connection, and model steps', () => {
		const connected = provider({ apiKey: 'k', enabledModels: ['m'] });
		const isConnected = (p: ProviderConfig) => p.apiKey.length > 0;
		expect(stepBlocker('personas', [], isConnected)).toBe('');
		expect(stepBlocker('provider', [], isConnected)).toBe('Choose at least one provider.');
		expect(stepBlocker('apikey', [connected], isConnected)).toBe('');
		expect(stepBlocker('apikey', [provider({})], isConnected)).toBe(
			'Connect OpenAI to continue.'
		);
		expect(
			stepBlocker('model', [provider({ enabledModels: ['text-embedding-3'] })], isConnected)
		).toBe('Pick a model for OpenAI.');
		expect(stepBlocker('embedding', [], isConnected)).toBe('');
	});

	it('falls back to an enabled chat model for the default', () => {
		const options = defaultModelOptions([
			provider({ id: 'a', enabledModels: ['embed-1', 'm1', 'm2'] }),
			provider({ id: 'b', enabledModels: ['n1'] })
		]);
		expect(options.map((o) => o.modelId)).toEqual(['m1', 'm2', 'n1']);
		expect(resolveDefaultModel(options, 'a', 'm2')?.modelId).toBe('m2');
		expect(resolveDefaultModel(options, 'b', 'gone')?.modelId).toBe('n1');
		expect(resolveDefaultModel(options, 'c', '')?.modelId).toBe('m1');
		expect(resolveDefaultModel([], 'a', 'm1')).toBeUndefined();
	});

	it('offers listed embedding models from selected providers only', () => {
		const listed = { models: ['m', 'embed-1'], enabledModels: ['m'] };
		const options = listEmbeddingModelOptions(
			embeddingCandidates(
				[provider({ id: 'a', ...listed }), provider({ id: 'b', enabled: true, ...listed })],
				['a']
			)
		);
		expect(options.map((o) => `${o.providerId}:${o.model}`)).toEqual(['a:embed-1']);
	});

	it('builds the memory payload for the selected embedding', () => {
		const memory = defaultMemorySettings();
		expect(embeddingSelectionPayload(null, '', [], '')).toBeNull();
		expect(embeddingSelectionPayload(memory, '', [], '')?.embedding.model).toBe('');
		expect(
			embeddingSelectionPayload(memory, PRIVATE_MEMORY_KEY, [], 'http://ollama')?.embedding
		).toMatchObject({
			provider: 'ollama',
			model: PRIVATE_MEMORY.pullName,
			base_url: 'http://ollama'
		});
		expect(
			embeddingSelectionPayload(memory, 'openai:text-embedding-3-small', [option], '')
				?.embedding
		).toMatchObject({
			provider_id: 'openai',
			model: 'text-embedding-3-small',
			api_key: 'sk-test'
		});
		expect(embeddingSelectionPayload(memory, 'missing:model', [option], '')).toBe(memory);
	});

	it('describes the embedding choice for the review step', () => {
		expect(embeddingReviewLabel(PRIVATE_MEMORY_KEY, [])).toBe(
			`Local · ${PRIVATE_MEMORY.pullName}`
		);
		expect(embeddingReviewLabel('', [])).toBe('Skipped');
		expect(embeddingReviewLabel('openai:text-embedding-3-small', [option])).toBe(
			'text-embedding-3-small'
		);
		expect(embeddingReviewLabel('missing:model', [option])).toBe('—');
	});

	it('enables exactly the selected providers and keeps the chosen default', () => {
		const draft = {
			...defaultSettings(),
			providers: [
				provider({ id: 'a', enabled: true }),
				provider({ id: 'b', enabledModels: ['embed-1', 'm1', 'm2'] })
			]
		};
		const result = completedSetupSettings(draft, ['b'], { providerId: 'b', modelId: 'm2' });
		expect(result.providers.map((p) => p.enabled)).toEqual([false, true]);
		expect(result.providers[1]).toMatchObject({
			enabledModels: ['m1', 'm2', 'embed-1'],
			selectedModel: 'm2'
		});
		expect(result.defaultProviderId).toBe('b');
		expect(result.defaultModelId).toBe('m2');
	});

	it('enables the provider behind the chosen embedding model', () => {
		const draft = {
			...defaultSettings(),
			providers: [
				provider({ id: 'a', enabledModels: ['m1'] }),
				provider({ id: 'ollama', method: 'ollama' })
			]
		};
		const chosen = { providerId: 'a', modelId: 'm1' };
		const memory = embeddingSelectionPayload(
			defaultMemorySettings(),
			PRIVATE_MEMORY_KEY,
			[],
			'http://127.0.0.1:11434'
		)!;
		const result = completedSetupSettings(draft, ['a'], chosen, memory);
		expect(result.providers[1]).toMatchObject({
			enabled: true,
			enabledModels: [PRIVATE_MEMORY.pullName]
		});
		expect(result.cometmind.memory.embedding.model).toBe(PRIVATE_MEMORY.pullName);
		expect(result.defaultModelId).toBe('m1');
		expect(
			completedSetupSettings(result, ['a'], chosen, undefined, true).providers[1]
		).toMatchObject({ enabled: true });
	});
});
