import { describe, expect, it } from 'vitest';
import type { ProviderConfig } from '#lib/types.js';
import {
	countEnabledModels,
	countEnabledProviders,
	filterProviderModels,
	modelsSectionWarningText,
	mergeFetchedModels,
	withManualModel,
	withoutManualModel
} from './settings-panel-models';

function provider(
	partial: Pick<ProviderConfig, 'id' | 'enabled' | 'models' | 'enabledModels'>
): ProviderConfig {
	return {
		name: partial.id,
		method: 'openai',
		baseURL: '',
		apiKey: '',
		selectedModel: partial.enabledModels[0] ?? '',
		...partial
	};
}

describe('filterProviderModels', () => {
	const openai = provider({
		id: 'openai',
		enabled: true,
		models: ['gpt-5', 'GPT-4o', 'o3'],
		enabledModels: []
	});

	it('returns no models without a provider', () => {
		expect(filterProviderModels(undefined, 'gpt')).toEqual([]);
	});

	it('returns the provider model list as-is for a blank search', () => {
		expect(filterProviderModels(openai, '   ')).toBe(openai.models);
	});

	it('matches case-insensitively on trimmed search text', () => {
		expect(filterProviderModels(openai, ' gpt ')).toEqual(['gpt-5', 'GPT-4o']);
	});
});

describe('enabled counts', () => {
	const providers = [
		provider({ id: 'a', enabled: true, models: ['m1', 'm2'], enabledModels: ['m1', 'm2'] }),
		provider({ id: 'b', enabled: false, models: ['m3'], enabledModels: ['m3'] }),
		provider({ id: 'c', enabled: true, models: ['m4'], enabledModels: [] })
	];

	it('counts enabled providers', () => {
		expect(countEnabledProviders(providers)).toBe(2);
	});

	it('counts enabled models only on enabled providers', () => {
		expect(countEnabledModels(providers)).toBe(2);
	});
});

describe('modelsSectionWarningText', () => {
	it('warns on the models tab with pending changes and no enabled models', () => {
		expect(modelsSectionWarningText('models', true, 0)).toBe(
			'Enable at least one model to send messages.'
		);
	});

	it('stays silent otherwise', () => {
		expect(modelsSectionWarningText('models', false, 0)).toBe('');
		expect(modelsSectionWarningText('models', true, 1)).toBe('');
		expect(modelsSectionWarningText('app', true, 0)).toBe('');
	});
});

describe('withManualModel', () => {
	const base = provider({
		id: 'custom',
		enabled: false,
		models: ['a'],
		enabledModels: []
	});

	it('adds the trimmed name to the list, enables it, and enables the provider', () => {
		expect(withManualModel(base, '  my-model ')).toEqual({
			enabled: true,
			models: ['a', 'my-model'],
			enabledModels: ['my-model'],
			manualModels: ['my-model']
		});
	});

	it('does not duplicate a model that is already listed', () => {
		const patch = withManualModel({ ...base, enabledModels: ['a'] }, 'a');
		expect(patch?.models).toEqual(['a']);
		expect(patch?.enabledModels).toEqual(['a']);
		expect(withManualModel(base, 'a')?.enabledModels).toEqual(['a']);
	});

	it('ignores blank input', () => {
		expect(withManualModel(base, '   ')).toBeUndefined();
	});

	it('marks a listed model as manual once, and keeps earlier manual models', () => {
		const withOne = { ...base, manualModels: ['x'], models: ['a', 'x'] };
		expect(withManualModel(withOne, 'a')?.manualModels).toEqual(['x', 'a']);
		expect(
			withManualModel({ ...withOne, manualModels: ['x', 'a'] }, 'a')?.manualModels
		).toEqual(['x', 'a']);
	});
});

describe('withoutManualModel', () => {
	const base = provider({
		id: 'custom',
		enabled: true,
		models: ['a', 'hand', 'other-hand'],
		enabledModels: ['hand', 'a']
	});
	const manual = { ...base, manualModels: ['hand', 'other-hand'] };

	it('removes the model from the list, the enabled models and the manual marks', () => {
		expect(withoutManualModel(manual, 'hand')).toEqual({
			models: ['a', 'other-hand'],
			enabledModels: ['a'],
			manualModels: ['other-hand'],
			selectedModel: 'a'
		});
	});

	it('clears the selected model when the last enabled model goes', () => {
		const only = { ...manual, enabledModels: ['hand'] };
		expect(withoutManualModel(only, 'hand')?.selectedModel).toBe('');
	});

	it('refuses to remove a model the user did not add by hand', () => {
		expect(withoutManualModel(manual, 'a')).toBeUndefined();
		expect(withoutManualModel(base, 'a')).toBeUndefined();
	});
});

describe('mergeFetchedModels', () => {
	const current = provider({
		id: 'custom',
		enabled: true,
		models: ['old-fetched', 'hand', 'hand-off'],
		enabledModels: ['old-fetched', 'hand']
	});
	const withManual = { ...current, manualModels: ['hand', 'hand-off'] };

	it('keeps manual models, enabled or not, and drops retired fetched ones', () => {
		const merged = mergeFetchedModels(withManual, ['new-a', 'new-b']);
		expect(merged.models).toEqual(['new-a', 'new-b', 'hand', 'hand-off']);
		expect(merged.enabledModels).toEqual(['hand']);
		expect(merged.selectedModel).toBe('hand');
	});

	it('does not list a manual model twice when the provider now lists it', () => {
		expect(mergeFetchedModels(withManual, ['hand', 'x']).models).toEqual([
			'hand',
			'x',
			'hand-off'
		]);
	});

	it('drops retired models when nothing was added by hand', () => {
		const merged = mergeFetchedModels(current, ['new-a']);
		expect(merged).toEqual({ models: ['new-a'], enabledModels: [], selectedModel: '' });
	});

	it('keeps the selected model when it is still listed', () => {
		const merged = mergeFetchedModels({ ...current, enabledModels: [], selectedModel: 'x' }, [
			'x'
		]);
		expect(merged.selectedModel).toBe('x');
	});
});
