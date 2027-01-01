import { describe, expect, it } from 'vitest';
import { modelStore, type ModelLimitEntry } from './model.svelte';

describe('modelStore.applyLimits', () => {
	it('merges catalog limits including modalities for disabled models via limitFor', () => {
		modelStore.setProviders(
			[
				{
					id: 'openai',
					name: 'OpenAI',
					method: 'openai',
					enabled: true,
					baseURL: '',
					apiKey: '',
					models: ['o3-mini', 'gpt-4o'],
					enabledModels: ['gpt-4o'],
					selectedModel: 'gpt-4o'
				}
			],
			'openai',
			'gpt-4o'
		);

		const entries: ModelLimitEntry[] = [
			{
				providerId: 'openai',
				modelId: 'o3-mini',
				context: 200_000,
				output: 100_000,
				limitSource: 'catalog',
				vision: false,
				visionKnown: true,
				inputModalities: ['text'],
				reasoningEffortOptions: []
			},
			{
				providerId: 'openai',
				modelId: 'gpt-4o',
				context: 128_000,
				output: 16_384,
				limitSource: 'catalog',
				vision: true,
				visionKnown: true,
				inputModalities: ['text', 'image'],
				reasoningEffortOptions: ['low', 'medium', 'high']
			}
		];
		modelStore.applyLimits(entries);

		const disabled = modelStore.limitFor('openai', 'o3-mini');
		expect(disabled?.context).toBe(200_000);
		expect(disabled?.vision).toBe(false);
		expect(disabled?.visionKnown).toBe(true);
		expect(disabled?.inputModalities).toEqual(['text']);

		expect(modelStore.selected?.modelId).toBe('gpt-4o');
		expect(modelStore.selected?.vision).toBe(true);
		expect(modelStore.selected?.context).toBe(128_000);
		expect(modelStore.selected?.inputModalities).toEqual(['text', 'image']);
	});
});

it('resolves inactive personas by exact pair and never changes the restored selection', () => {
	const provider = {
		id: 'p',
		name: 'Test',
		method: 'openai' as const,
		enabled: true,
		baseURL: '',
		apiKey: '',
		models: ['first', 'global', 'x:y'],
		enabledModels: ['first', 'global', 'x:y'],
		selectedModel: 'global'
	};
	const other = { ...provider, id: 'p:x', models: ['y'], enabledModels: ['y'] };
	const preferences = { souma: { defaultModel: { providerId: 'p:x', modelId: 'y' } } };
	modelStore.setProviders([provider, other], 'p', 'global', preferences);
	expect(modelStore.resolveDefault('souma')?.providerId).toBe('p:x');
	expect(modelStore.resolveDefault('orb')?.modelId).toBe('global');
	modelStore.selectByProviderModel('p:x', 'y');
	modelStore.setProviders([provider], 'p', 'global', preferences);
	expect(modelStore.resolveDefault('souma')?.modelId).toBe('global');
	expect(modelStore.selected?.providerId).toBe('p:x');
	modelStore.selectDefault();
	modelStore.setProviders([provider], 'missing', 'missing', preferences);
	expect(modelStore.resolveDefault('souma')?.modelId).toBe('first');
	modelStore.setProviders([]);
	expect(modelStore.resolveDefault('souma')).toBeNull();
});
