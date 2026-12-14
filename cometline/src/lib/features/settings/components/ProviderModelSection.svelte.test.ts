// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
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

function renderSection(onAddModel = vi.fn()) {
	const view = render(ProviderModelSection, {
		provider,
		filteredModels: [],
		onUpdate: vi.fn(),
		onAddModel,
		onFetchModels: vi.fn(),
		onToggleModel: vi.fn()
	});
	return { ...view, onAddModel };
}

afterEach(() => {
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
});
