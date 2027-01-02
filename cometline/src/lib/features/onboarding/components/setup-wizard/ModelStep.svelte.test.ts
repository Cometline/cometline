// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import ModelStep from './ModelStep.svelte';
import type { ModelFetchStatus } from '#lib/stores/settings.svelte.js';
import type { ProviderConfig } from '#lib/types.js';

const provider: ProviderConfig = {
	id: 'custom',
	name: 'Custom',
	method: 'openai-compatible',
	enabled: true,
	baseURL: 'https://x.test/v1',
	apiKey: 'k',
	selectedModel: '',
	models: [],
	enabledModels: []
};

function renderStep(fetchStatus: ModelFetchStatus) {
	return render(ModelStep, {
		providers: [provider],
		activeProviderId: provider.id,
		provider,
		filteredModels: [],
		modelFilter: '',
		canFetch: () => true,
		fetchStatus,
		onShowProvider: vi.fn(),
		onFetchModels: vi.fn(),
		modelOptions: [],
		defaultModel: undefined,
		findProvider: () => provider,
		onSelectModel: vi.fn(),
		onAddModel: vi.fn(),
		onRemoveModel: vi.fn(),
		onPatchProvider: vi.fn(),
		onSetDefault: vi.fn()
	});
}

describe('ModelStep fetch progress', () => {
	it('shows the retry count while the fetch retries', () => {
		const { getByText } = renderStep({ fetching: true, attempt: 3, failure: null });
		expect(getByText('Retrying (3/4)')).toBeTruthy();
	});

	it('shows the failure and the attempt count once the fetch gives up', () => {
		const { getByRole, getByText } = renderStep({
			fetching: false,
			attempt: 0,
			failure: { message: '503: busy', attempts: 4 }
		});
		expect(getByRole('alert').textContent).toContain('503: busy');
		expect(getByRole('alert').textContent).toContain('stopped after 4 attempts');
		expect(getByText('Fetch models')).toBeTruthy();
	});
});
