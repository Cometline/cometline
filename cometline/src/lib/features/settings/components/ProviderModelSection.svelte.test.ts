// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import ProviderModelSection from './providers/ProviderModelSection.svelte';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import type { ProviderConfig } from '#lib/types.js';

vi.mock('#lib/client/cometmind.js', () => ({
	lookupModelCatalog: vi.fn(() => Promise.resolve([]))
}));

const provider: ProviderConfig = {
	id: 'custom',
	name: 'Custom',
	method: 'openai-compatible',
	enabled: false,
	baseURL: 'https://x.test/v1',
	apiKey: 'k',
	selectedModel: '',
	models: [],
	enabledModels: []
};

function renderSection(onAddModel = vi.fn(), current: ProviderConfig = provider) {
	const onRemoveModel = vi.fn();
	const view = render(ProviderModelSection, {
		provider: current,
		filteredModels: current.models,
		onUpdate: vi.fn(),
		onAddModel,
		onRemoveModel,
		onFetchModels: vi.fn(),
		onToggleModel: vi.fn()
	});
	return { ...view, onAddModel, onRemoveModel };
}

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('ProviderModelSection manual models', () => {
	it('adds a typed model name and clears the field', async () => {
		const { getByLabelText, getByText, onAddModel } = renderSection();
		const input = getByLabelText('Model name to add') as HTMLInputElement;
		const add = getByText('Add model') as HTMLButtonElement;
		expect(add.disabled).toBe(true);

		await fireEvent.input(input, { target: { value: ' my-model ' } });
		expect(add.disabled).toBe(false);
		await fireEvent.click(add);

		expect(onAddModel).toHaveBeenCalledWith(' my-model ');
		expect(input.value).toBe('');
	});

	it('shows the failure and keeps manual add available after a failed fetch', async () => {
		vi.stubGlobal('window', {
			...window,
			electronAPI: {
				fetchProviderModels: vi.fn().mockRejectedValue(new Error('401: bad key'))
			}
		});
		await settingsStore.fetchModelsFor(provider).catch(() => {});

		const { getByRole, getByLabelText } = renderSection();
		expect(getByRole('alert').textContent).toContain('Could not fetch models: 401: bad key');
		expect(getByRole('alert').textContent).toContain('add models by hand');
		expect((getByLabelText('Model name to add') as HTMLInputElement).disabled).toBe(false);
	});

	it('offers Remove only on models added by hand', async () => {
		const { queryByLabelText, getByLabelText, onRemoveModel } = renderSection(vi.fn(), {
			...provider,
			models: ['fetched', 'hand'],
			manualModels: ['hand']
		});
		expect(queryByLabelText('Remove fetched')).toBeNull();
		await fireEvent.click(getByLabelText('Remove hand'));
		expect(onRemoveModel).toHaveBeenCalledWith('hand');
	});

	it('hides a failure after the key changes', async () => {
		const failing = { ...provider, id: 'key-change' };
		vi.stubGlobal('window', {
			...window,
			electronAPI: {
				fetchProviderModels: vi.fn().mockRejectedValue(new Error('401: bad key'))
			}
		});
		await settingsStore.fetchModelsFor(failing).catch(() => {});

		expect(renderSection(vi.fn(), failing).queryByRole('alert')).not.toBeNull();
		cleanup();
		expect(
			renderSection(vi.fn(), { ...failing, apiKey: 'fixed' }).queryByRole('alert')
		).toBeNull();
	});

	it('shows Retrying only for the provider that is retrying', async () => {
		vi.useFakeTimers();
		vi.stubGlobal('window', {
			...window,
			electronAPI: { fetchProviderModels: vi.fn().mockRejectedValue(new Error('503: busy')) }
		});
		const retrying = { ...provider, id: 'retrying' };
		const done = settingsStore.fetchModelsFor(retrying).catch(() => {});
		await vi.advanceTimersByTimeAsync(1000);

		const first = renderSection(vi.fn(), retrying);
		expect(first.getByText('Retrying (2/4)')).toBeTruthy();
		first.unmount();
		const second = renderSection(vi.fn(), { ...provider, id: 'idle' });
		const fetchButton = second.getByText('Fetch models') as HTMLButtonElement;
		expect(fetchButton.disabled).toBe(false);
		second.unmount();

		await vi.advanceTimersByTimeAsync(10_000);
		await done;
	});
});
